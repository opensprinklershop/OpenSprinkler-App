/* global $, md5 */

/* OpenSprinkler App
 * Copyright (C) 2015 - present, Samer Albahra. All rights reserved.
 *
 * This file is part of the OpenSprinkler project <http://opensprinkler.com>.
 *
 * This program is free software; you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

// Configure module
var OSApp = OSApp || {};
OSApp.Firmware = OSApp.Firmware || {};

OSApp.Firmware.Constants = {

	// Ensure error codes align with reboot causes in Firmware defines.h
	// Do NOT use Language._ to translate these here during definition. Do it when rendering!
	// FIXME: all enums should follow the pattern of an array with objects with id/name. Example: [{id: -4, name: "Empty Response"}]
	rebootReasons: {
		0: "None",
		1: "Factory Reset",
		2: "Reset Button",
		3: "WiFi Change",
		4: "Web Request",
		5: "Web Request",
		6: "WiFi Configure",
		7: "Firmware Update",
		8: "Weather Failure",
		9: "Network Failure",
		10: "Clock Update",
		11: "Program Triggered",
		12: "Loop Stall",
		13: "Crash (Exception)",
		14: "Watchdog",
		15: "Brownout",
		16: "Software Restart",
		99: "Power On"
	}
};

OSApp.Firmware.nativeHttpReady = false;

OSApp.Firmware.normalizeDirectHost = function( host, prefix ) {
	void prefix;
	if ( typeof host !== "string" || !host ) {
		return host;
	}

	var cleanHost = host.replace( /^https?:\/\//i, "" );

	// Strip standard ports 80/443 for both connections to avoid protocol/port mismatch blocks.
	cleanHost = cleanHost.replace( /:(?:80|443)(?=(?:$|\/|\?))/i, "" );

	return cleanHost;
};

OSApp.Firmware.canUseNativeHttp = function( url ) {
	return !!(
		OSApp.currentDevice && ( OSApp.currentDevice.isAndroid || OSApp.currentDevice.isiOS ) &&
		!OSApp.currentSession.token &&
		typeof url === "string" &&
		/^https:\/\//i.test( url ) &&
		window.cordova &&
		window.cordova.plugin &&
		window.cordova.plugin.http &&
		typeof window.cordova.plugin.http.sendRequest === "function"
	);
};

OSApp.Firmware.ensurePinnedNativeHttp = function( callback ) {
	callback = callback || function() {};

	if ( OSApp.Firmware.nativeHttpReady ) {
		callback( true );
		return;
	}

	if ( !window.cordova || !window.cordova.plugin || !window.cordova.plugin.http ||
		typeof window.cordova.plugin.http.setServerTrustMode !== "function" ) {
		callback( false );
		return;
	}

	// Use "nocheck" so the native HTTP client accepts the device's self-signed cert.
	// The cert is fetched from the device and shown to the user before trust is granted
	// (see OSApp.SSL.showCertDialog), so this is acceptable for a trusted local network.
	window.cordova.plugin.http.setServerTrustMode( "nocheck", function() {
		OSApp.Firmware.nativeHttpReady = true;
		callback( true );
	}, function() {
		callback( false );
	} );
};

OSApp.Firmware.nativeHttpRequest = function( obj ) {
	var defer = $.Deferred();

	OSApp.Firmware.ensurePinnedNativeHttp( function( ready ) {
		if ( !ready ) {
			defer.reject( { status: 0, statusText: "error" } );
			return;
		}

		var options = {
			method: ( obj.type || "GET" ).toLowerCase(),
			headers: obj.headers || {}
		};

		if ( options.method === "post" && obj.data ) {
			options.data = obj.data;
			options.serializer = "urlencoded";
		}

		if ( typeof obj.timeout === "number" && obj.timeout > 0 && typeof window.cordova.plugin.http.setRequestTimeout === "function" ) {
			window.cordova.plugin.http.setRequestTimeout( Math.max( 1, Math.round( obj.timeout / 1000 ) ) );
		}

		window.cordova.plugin.http.sendRequest( obj.url, options, function( response ) {
			var data = response && typeof response.data !== "undefined" ? response.data : "";

			if ( obj.dataType === "json" && typeof data === "string" ) {
				try {
					data = JSON.parse( data );
				} catch {
					defer.reject( { status: response.status || 0, statusText: "parsererror" } );
					return;
				}
			}

			defer.resolve( data );
		}, function( error ) {
			defer.reject( {
				status: error && typeof error.status === "number" ? error.status : 0,
				statusText: error && error.error ? error.error : "error"
			} );
		} );
	} );

	return defer.promise();
};

// Requests that change controller state (routed through the "change" queue,
// sent as POST on newer firmware). Includes the Expanded Sensor API mutations.
// A /jo reply to an unaccepted password is HTTP 200 with only the firmware
// version in it ({"fwv":240}). Without this check the caller mistakes it for a
// successful probe, and every version/feature decision is then made on missing
// data. A real reply always carries the timezone.
OSApp.Firmware.isUnauthorizedOptions = function( data ) {
	return !!( data && typeof data === "object" &&
		typeof data.fwv !== "undefined" && typeof data.tz === "undefined" );
};

OSApp.Firmware.isChangeRequest = function( dest ) {
	return /\/(?:cv|cs|csn|cr|cp|uwa|dp|dsn|dsl|co|cl|cu|up|cm|sp|pq|dl|sa|sc|sb|sn)(?:\?|$)/.test( dest );
};

// Expanded Sensor API endpoints (upstream 2.2.1(5)); the sensor pages expect
// upstream promise semantics: any firmware result other than 1 rejects.
OSApp.Firmware.isSensorApiRequest = function( dest ) {
	return /\/(?:jsn|csn|dsn|jsd|jsl|dsl|jpa)(?:\?|$)/.test( dest );
};

// Plain reads that several modules ask for at the same moment (feature probes,
// menu, start page, dashboard). One reply serves all of them.
OSApp.Firmware.SHARED_READS = /^\/(?:ap|wb|cg|sl|se|ml)\?pw=$/;
OSApp.Firmware._sharedReads = {};

// Wrapper function to communicate with OpenSprinkler. A plain read that is
// already under way is not sent a second time; any request that carries
// parameters may change what the reads return, so later reads are sent anew.
OSApp.Firmware.sendToOS = function( dest, type, options ) {
	var firmware = OSApp.Firmware,
		session = OSApp.currentSession,
		signal = options && typeof options === "object" && options.signal,
		key, request, forget;

	if ( !firmware.SHARED_READS.test( dest ) || signal ) {
		if ( /&/.test( dest ) && !/^\/ir\?/.test( dest ) ) {
			firmware._sharedReads = {};
		}
		if ( /^\/cs\?/.test( dest ) ) {
			OSApp.Sites._specialAt = 0;
		}
		return firmware.request( dest, type, options );
	}

	key = [ session.ip, session.token, session.pass, dest, type || "text", !!( options && options.rawResult ) ].join( "|" );
	if ( firmware._sharedReads[ key ] ) {
		return firmware._sharedReads[ key ];
	}
	request = firmware.request( dest, type, options );
	firmware._sharedReads[ key ] = request;
	forget = function() {
		if ( firmware._sharedReads[ key ] === request ) {
			delete firmware._sharedReads[ key ];
		}
	};
	if ( request && typeof request.then === "function" ) {
		request.then( forget, forget );
	} else {
		forget();
	}
	return request;
};

// Send one request.
// options: number (request timeout in ms) or { timeout: ms, signal: AbortSignal,
// rawResult: true (hand an error reply {"result":n} on as it is, without a
// message), noRetry: true (send the request only once) }
OSApp.Firmware.request = function( dest, type, options ) {

	// Inject password into the request
	dest = dest.replace( /([?&])pw=/, "$1pw=" + encodeURIComponent( OSApp.currentSession.pass ) );
	type = type || "text";

	var requestOptions = ( options && typeof options === "object" ) ? options : {},
		timeout = ( typeof options === "number" ) ? options : requestOptions.timeout;

	// Designate AJAX queue based on command type
	var isChange = OSApp.Firmware.isChangeRequest( dest ),
		isSensorApi = OSApp.Firmware.isSensorApiRequest( dest ),
		queue = isChange ? "change" : "default",

		// Use POST when sending data to the controller (requires firmware 2.1.8 or newer)
		usePOST = ( isChange && OSApp.Firmware.checkOSVersion( 300 ) ),
		urlDest = usePOST ? dest.split( "?" )[ 0 ] : dest,
		requestTimeout = ( typeof timeout === "number" ) ? timeout : ( OSApp.currentSession.token ? 30000 : undefined ),
		normalizedIp = OSApp.currentSession.token ? OSApp.currentSession.ip : OSApp.Firmware.normalizeDirectHost( OSApp.currentSession.ip, OSApp.currentSession.prefix ),
		obj = {
			url: OSApp.currentSession.token ? OSApp.Utils.otcForwardBase( OSApp.currentSession.token, OSApp.currentSession.otcServer ) + urlDest : OSApp.currentSession.prefix + normalizedIp + urlDest,
			type: usePOST ? "POST" : "GET",
			data: usePOST ? OSApp.Firmware.getUrlVars( dest ) : null,
			dataType: type,
			// Cloud-forwarded OTC requests can exceed the global 10s ajax timeout.
			// Use a larger default unless a caller explicitly passes a timeout.
			timeout: requestTimeout,
			headers: {},
			shouldRetry: function( xhr, current ) {
				if ( ( requestOptions.signal && requestOptions.signal.aborted ) || requestOptions.noRetry ) {
					return false;
				}
				// Optional endpoints (Expanded Sensor API /jsn, /jsd) are absent on
				// firmware < 2.4.0(228). Same-origin that is a clean 404; cross-origin
				// (hosted UI -> device) the firmware's 404 carries no CORS header, so
				// the browser hides it and reports status 0 ("CORS Missing Allow
				// Origin"). Either way retrying is pointless. Crucially we must NOT run
				// $.ajaxq.abort() here: /jsn and /jsd share the "default" queue with
				// each other, so aborting the queue drops the sibling request without
				// ever settling its promise and the connect chain in sites.js hangs
				// until the 15 s watchdog fires "Connection timed-out". Give up only
				// this one request.
				if ( isSensorApi ) {
					return false;
				}
				if ( xhr.status === 404 ) {
					return false;
				}
				if ( xhr.status === 0 && xhr.statusText === "abort" || OSApp.Constants.http.RETRY_COUNT < current ) {
					$.ajaxq.abort( queue );
					return false;
				}
				return true;
			}
		},
		defer,
		activeRequest = null,
		abortRequest = function() {
			if ( activeRequest ) {
				activeRequest.abort();
			}
		};

	if ( OSApp.currentSession.auth ) {
		obj.headers.Authorization = "Basic " + btoa( OSApp.currentSession.authUser + ":" + OSApp.currentSession.authPass );
	}
	if ( OSApp.currentSession.auth || requestOptions.signal ) {
		$.extend( obj, {
			beforeSend: function( xhr ) {
				activeRequest = xhr;
				if ( obj.headers.Authorization ) {
					xhr.setRequestHeader( "Authorization", obj.headers.Authorization );
				}
				if ( requestOptions.signal && requestOptions.signal.aborted ) {
					xhr.abort();
					return false;
				}
			}
		} );
	}

	// Binary / blob transfers (sensor log export, /jsl) use fetch() so that the
	// response headers (X-OS-* pagination) and the raw body are available.
	if ( type === "arraybuffer" || type === "arraybuffer-response" || type === "blob" ) {
		const includeResponse = type === "arraybuffer-response";
		const fetchHeaders = {};
		if ( obj.headers.Authorization ) {
			fetchHeaders[ "Authorization" ] = obj.headers.Authorization;
		}
		const abortController = typeof AbortController === "function" ? new AbortController() : null;
		const fetchOptions = { headers: fetchHeaders };
		const isSensorLog = /\/jsl(?:\?|$)/.test( dest );
		if ( abortController ) {
			fetchOptions.signal = abortController.signal;
		} else if ( requestOptions.signal ) {
			fetchOptions.signal = requestOptions.signal;
		}
		defer = $.Deferred();
		const abortFetch = function() {
			if ( abortController ) {
				abortController.abort();
			}
			defer.reject( { status: 0, statusText: "abort" } );
		};
		if ( requestOptions.signal ) {
			if ( requestOptions.signal.aborted ) {
				abortFetch();
				return defer.promise();
			}
			requestOptions.signal.addEventListener( "abort", abortFetch, { once: true } );
		}
		const fetchTimeout = setTimeout( function() {
			if ( abortController ) {
				abortController.abort();
			}
			defer.reject( { status: 0, statusText: "timeout" } );
		}, type === "blob" ? 10 * 60 * 1000 : ( requestTimeout || $.ajaxSettings.timeout || 10000 ) );
		const handleBinaryFirmwareResponse = function( data ) {
			if ( data && data.result === 1 ) {
				return $.Deferred().reject( { status: 0, statusText: "parsererror" } );
			}
			if ( data && data.result === 2 ) {
				return $.Deferred().reject( { status: 401 } );
			}
			return $.Deferred().reject( data );
		};
		fetch( obj.url, fetchOptions )
			.then( function( r ) {
				if ( !r.ok ) {
					throw { status: r.status };
				}
				var contentType = r.headers.get( "Content-Type" ) || "";
				if ( isSensorLog && /json/i.test( contentType ) ) {
					return r.json().then( function( data ) {
						// result 80: no log yet (upstream); treat as empty log
						if ( data && data.result === 80 ) {
							if ( type === "blob" ) {
								return new Blob( [ "uuid,timestamp,value\n" ], { type: "text/csv;charset=utf-8;" } );
							}
							var emptyLog = new ArrayBuffer( 0 );
							emptyLog.noLogHeader = true;
							return includeResponse ? { data: emptyLog, headers: r.headers } : emptyLog;
						}
						return handleBinaryFirmwareResponse( data );
					} );
				}
				if ( isSensorLog && ( type === "blob" ? !/^text\/csv(?:\s*;|$)/i.test( contentType ) :
					!/^application\/octet-stream(?:\s*;|$)/i.test( contentType ) ) ) {
					return $.Deferred().reject( { status: 0, statusText: "parsererror" } );
				}
				return ( type === "blob" ? r.blob() : r.arrayBuffer() ).then( function( data ) {
					return includeResponse ? { data: data, headers: r.headers } : data;
				} );
			} )
			.then( function( response ) {
				var buf = includeResponse ? response.data : response;
				if ( type !== "blob" && isSensorLog && ( !( buf instanceof ArrayBuffer ) || buf.byteLength % 10 !== 0 ) ) {
					return $.Deferred().reject( { status: 0, statusText: "parsererror" } );
				}
				return response;
			} )
			.then( function( buf ) { defer.resolve( buf ); } )
			.catch( function( err ) { defer.reject( err ); } )
			.finally( function() {
				clearTimeout( fetchTimeout );
				if ( requestOptions.signal ) {
					requestOptions.signal.removeEventListener( "abort", abortFetch );
				}
			} );
		return defer.promise();
	}

	if ( requestOptions.signal ) {
		requestOptions.signal.addEventListener( "abort", abortRequest, { once: true } );
	}

	if ( OSApp.currentSession.fw183 ) {

		// Firmware 1.8.3 has a bug handling the time stamp in the GET request
		$.extend( obj, {
			cache: "true"
		} );
	}

	var request = OSApp.Firmware.canUseNativeHttp( obj.url ) ? OSApp.Firmware.nativeHttpRequest( obj ) : $.ajaxq( queue, obj );

	defer = request.then(
		function( data ) {
			// In case the data type was incorrect, attempt to fix.
			// If fix not possible, return string
			if ( typeof data === "string" ) {
				try {
					data = $.parseJSON( data );
				} catch {
					return data;
				}
			}

			// Don't need to handle this situation for OSPi or firmware below 2.1.0
			if ( typeof data !== "object" || typeof data.result !== "number" ) {
				return data;
			}

			// Return as successful
			if ( data.result === 1 ) {
				return data;
			}

			// Expanded Sensor API: upstream promise semantics (reject on any error
			// code, friendly message for mutations). The sensor pages rely on this.
			if ( isSensorApi ) {
				if ( isChange ) {
					var sensorMsgs = {
						0x02: OSApp.Language._( "Check device password and try again." ),
						0x10: OSApp.Language._( "A required field is missing." ),
						0x11: OSApp.Language._( "A value is out of range." ),
						0x12: OSApp.Language._( "A field has an invalid format." ),
						0x30: OSApp.Language._( "Operation not permitted." ),
						0x41: OSApp.Language._( "Not enough storage space on the device to save this new entry. Please delete unused sensors, monitors or logs (or reduce logging) before adding new ones." )
					};
					OSApp.Errors.showError( ( sensorMsgs[ data.result ] || OSApp.Language._( "Please check input and try again." ) ) + " (Error " + data.result + ")" );
				}
				if ( data.result === 2 ) {
					return $.Deferred().reject( { "status": 401 } );
				} else if ( data.result === 32 ) {
					return $.Deferred().reject( { "status": 404 } );
				}
				return $.Deferred().reject( data );
			}

			// Irrigation extensions (/wb, /lk, /cg, /fs): hand the error reply on as it
			// is. OSApp.IrrigationExt.request() rejects it and shows the message for
			// the code; without this a read request ended in an empty reply here.
			if ( requestOptions.rawResult || /\/(?:wb|lk|cg|fs)\?/.test( dest ) ) {
				return data;
			}

			// Handle incorrect password
			if ( data.result === 2 ) {
				if ( isChange ) {
					OSApp.Errors.showError( OSApp.Language._( "Check device password and try again." ) );
				}

				// Resolve the promise so UI callbacks still run and loading indicators can clear.
				return $.Deferred().resolve( data ).promise();

			// Handle page not found by triggering fail
			} else if ( data.result === 32 ) {

				return $.Deferred().resolve( data ).promise();
			}

			// Only show error messages on setting change requests
			if ( isChange ) {
				if ( data.result === 48 ) {
					OSApp.Errors.showError(
						OSApp.Language._( "The selected station is already running or is scheduled to run." )
					);
				} else {
					OSApp.Errors.showError( OSApp.Language._( "Please check input and try again." ) );
				}

				// Resolve so downstream .done/.always handlers still run and the UI can recover.
				return $.Deferred().resolve( data ).promise();
			}

		},
		function( e ) {
			if ( requestOptions.signal && requestOptions.signal.aborted ) {
				return $.Deferred().reject( e );
			}
			if ( ( e.statusText === "timeout" || e.status === 0 ) && isChange ) {

				// Handle the connection timing out but only show error on setting change
				if ( OSApp.currentSession.prefix === "https://" ) {
					if ( OSApp.SSL && typeof OSApp.SSL.showCertDialog === "function" ) {
						OSApp.SSL.showCertDialog( OSApp.currentSession.ip, function( ready ) {
							if ( ready ) {
								OSApp.Errors.showError( OSApp.Language._( "Certificate trusted. Please retry your action." ) );
							}
						} );
					} else {
						OSApp.Errors.showError( OSApp.Language._( "Connection timed-out. Please try again." ) );
					}
				} else {
					OSApp.Errors.showError( OSApp.Language._( "Connection timed-out. Please try again." ) );
				}
			} else if ( e.status === 401 ) {

				//Handle unauthorized requests
				OSApp.Errors.showError( OSApp.Language._( "Check device password and try again." ) );
			}
			if ( isSensorApi ) {
				// Sensor pages need the failure to propagate (a failed /jsn must
				// not look like a successful empty response).
				return $.Deferred().reject( e );
			}
			return;
		}
	);
	defer.always( function() {
		activeRequest = null;
		if ( requestOptions.signal ) {
			requestOptions.signal.removeEventListener( "abort", abortRequest );
		}
	} );

	return defer;
};

/**
 * Probe a device endpoint (e.g. /jo or /jc) with a specific password.
 * Uses native HTTP plugin on Cordova/mobile to support self-signed SSL certs
 * and normalizes the host (stripping temporary OTA ports like 8080).
 */
OSApp.Firmware.probeDevice = function( tryPass, path, timeout ) {
	path = path || "/jo";
	timeout = ( typeof timeout === "number" ) ? timeout : 5000;
	var dest = path + "?pw=" + encodeURIComponent( tryPass );
	var normalizedIp = OSApp.currentSession.token
		? OSApp.currentSession.ip
		: OSApp.Firmware.normalizeDirectHost( OSApp.currentSession.ip, OSApp.currentSession.prefix );
	var url = OSApp.currentSession.token
		? OSApp.Utils.otcForwardBase( OSApp.currentSession.token, OSApp.currentSession.otcServer ) + dest
		: OSApp.currentSession.prefix + normalizedIp + dest;

	var obj = {
		url: url,
		type: "GET",
		dataType: "json",
		timeout: timeout,
		headers: {}
	};

	if ( OSApp.currentSession.auth ) {
		obj.headers.Authorization = "Basic " + btoa( OSApp.currentSession.authUser + ":" + OSApp.currentSession.authPass );
	}

	if ( OSApp.Firmware.canUseNativeHttp( obj.url ) ) {
		return OSApp.Firmware.nativeHttpRequest( obj );
	}
	return $.ajax( obj );
};

// OpenSprinkler feature detection functions
OSApp.Firmware.checkOSVersion = function( check ) {
	// Return early if we are missing controller object
	if ( $.isEmptyObject( OSApp.currentSession.controller ) ) {
		return false;
	}
	var version = OSApp.currentSession.controller.options.fwv;

	// If check is 4 digits then we need to include the minor version number as well
	if ( check >= 1000 ) {
		if ( isNaN( OSApp.currentSession.controller.options.fwm ) ) {
			return false;
		} else {
			version = version * 10 + OSApp.currentSession.controller.options.fwm;
		}
	}

	if ( OSApp.Firmware.isOSPi() ) {
		return false;
	} else {
		if ( check === version ) {
			return true;
		} else {
			return OSApp.Firmware.versionCompare( version.toString().split( "" ), check.toString().split( "" ) );
		}
	}
};

// Check if Gardena API is available (requires firmware 2.4.0 or newer and either Zigbee or Matter feature)
OSApp.Firmware.isGardenaAvailable = function() {
	if ( $.isEmptyObject( OSApp.currentSession.controller ) ) {
		return false;
	}

	var fwv = OSApp.currentSession.controller.options.fwv;
	var parsedFwv = 0;

	if ( typeof fwv === "number" ) {
		parsedFwv = fwv;
	} else if ( typeof fwv === "string" ) {
		if ( fwv.indexOf( "." ) !== -1 ) {
			var parts = fwv.split( "." );
			parsedFwv = ( parseInt( parts[ 0 ], 10 ) || 0 ) * 100 + ( parseInt( parts[ 1 ], 10 ) || 0 ) * 10 + ( parseInt( parts[ 2 ], 10 ) || 0 );
		} else {
			parsedFwv = parseInt( fwv, 10 ) || 0;
		}
	}

	if ( parsedFwv < 240 ) {
		return false;
	}

	if ( OSApp.Firmware.isOSPi() || OSApp.currentSession.controller.options.hwv === 64 || OSApp.currentSession.controller.options.hwv === 192 ) {
		return true;
	}

	var feature = OSApp.currentSession.controller.options.feature;
	var hasZigbee = false;
	var hasMatter = false;
	if ( feature ) {
		var featureStr = Array.isArray( feature ) ? feature.join( "," ) : String( feature );
		featureStr = featureStr.toUpperCase();
		hasZigbee = featureStr.indexOf( "ZIGBEE" ) !== -1;
		hasMatter = featureStr.indexOf( "MATTER" ) !== -1;
	}

	return hasZigbee || hasMatter;
};

// Check if Zigbee Station/Zone Control is available (requires firmware 2.4.0 or newer and Zigbee feature)
OSApp.Firmware.isZigbeeAvailable = function() {
	if ( $.isEmptyObject( OSApp.currentSession.controller ) ) {
		return false;
	}

	var fwv = OSApp.currentSession.controller.options.fwv;
	var parsedFwv = 0;

	if ( typeof fwv === "number" ) {
		parsedFwv = fwv;
	} else if ( typeof fwv === "string" ) {
		if ( fwv.indexOf( "." ) !== -1 ) {
			var parts = fwv.split( "." );
			parsedFwv = ( parseInt( parts[ 0 ], 10 ) || 0 ) * 100 + ( parseInt( parts[ 1 ], 10 ) || 0 ) * 10 + ( parseInt( parts[ 2 ], 10 ) || 0 );
		} else {
			parsedFwv = parseInt( fwv, 10 ) || 0;
		}
	}

	if ( parsedFwv < 240 ) {
		return false;
	}

	var feature = OSApp.currentSession.controller.options.feature;
	var hasZigbee = false;
	if ( feature ) {
		var featureStr = Array.isArray( feature ) ? feature.join( "," ) : String( feature );
		featureStr = featureStr.toUpperCase();
		hasZigbee = featureStr.indexOf( "ZIGBEE" ) !== -1;
	}

	return hasZigbee;
};

OSApp.Firmware.isOSPi = function() {
	if ( OSApp.currentSession.controller &&
		typeof OSApp.currentSession.controller.options === "object" &&
		typeof OSApp.currentSession.controller.options.fwv === "string" &&
		OSApp.currentSession.controller.options.fwv.search( /ospi/i ) !== -1 ) {

		return true;
	}
	return false;
};

OSApp.Firmware.versionCompare = function( ver, check ) {

	// Returns false when check < ver and 1 when check > ver

	var max = Math.max( ver.length, check.length ),
		result;

	while ( ver.length < max ) {
		ver.push( 0 );
	}

	while ( check.length < max ) {
		check.push( 0 );
	}

	for ( var i = 0; i < max; i++ ) {
		result = Math.max( -1, Math.min( 1, ver[ i ] - check[ i ] ) );
		if ( result !== 0 ) {
			break;
		}
	}

	if ( result === -1 ) {
		result = false;
	}

	return result;
};

OSApp.Firmware.getUrlVars = function( url ) {
	var hash,
		json = {},
		hashes = url.slice( url.indexOf( "?" ) + 1 ).split( "&" );

	for ( var i = 0; i < hashes.length; i++ ) {
		hash = hashes[ i ].split( "=" );
		json[ hash[ 0 ] ] = decodeURIComponent( hash[ 1 ].replace( /\+/g, "%20" ) );
	}
	return json;
};

OSApp.Firmware.checkOSPiVersion = function( check ) {
	var ver;

	if ( OSApp.Firmware.isOSPi() ) {
		var fwv = OSApp.currentSession.controller.options.fwv;
		if ( typeof fwv !== "string" ) {
			fwv = OSApp.Firmware.getOSVersion( fwv );
		}
		ver = fwv.split( "-" )[ 0 ];
		if ( ver !== check ) {
			ver = ver.split( "." );
			check = check.split( "." );
			return OSApp.Firmware.versionCompare( ver, check );
		} else {
			return true;
		}
	} else {
		return false;
	}
};

OSApp.Firmware.MIN_ONLINE_UPDATE_VERSION = 240;
OSApp.Firmware.MIN_ONLINE_UPDATE_VERSION_OSPI = "2.4.0";
OSApp.Firmware.CLASSIC_UPDATE_POST_MAX_BUILD = 193;

OSApp.Firmware.isOnlineUpdateSupported = function() {
	return true;
};

OSApp.Firmware.getCurrentBuildNumber = function() {
	if ( OSApp.Firmware.isOSPi() ) {
		return 0;
	}
	if ( typeof OSApp.currentSession.controller.options === "object" && typeof OSApp.currentSession.controller.options.fwm === "number" ) {
		return OSApp.currentSession.controller.options.fwm;
	}
	return 0;
};

OSApp.Firmware.shouldUseClassicUpdatePost = function() {
	if ( OSApp.Firmware.isOSPi() || !OSApp.Firmware.isOnlineUpdateSupported() ) {
		return false;
	}
	return OSApp.Firmware.getCurrentBuildNumber() > 0 &&
		OSApp.Firmware.getCurrentBuildNumber() <= OSApp.Firmware.CLASSIC_UPDATE_POST_MAX_BUILD;
};

OSApp.Firmware.getOSVersion = function( fwv ) {
	if ( !fwv && typeof OSApp.currentSession.controller.options === "object" ) {
		fwv = OSApp.currentSession.controller.options.fwv;
	}
	if ( typeof fwv === "string" && fwv.search( /ospi/i ) !== -1 ) {
		return fwv;
	} else {
		return ( fwv / 100 >> 0 ) + "." + ( ( fwv / 10 >> 0 ) % 10 ) + "." + ( fwv % 10 );
	}
};

OSApp.Firmware.getOSMinorVersion = function() {
	if ( !OSApp.Firmware.isOSPi() && typeof OSApp.currentSession.controller.options === "object" && typeof OSApp.currentSession.controller.options.fwm === "number" && OSApp.currentSession.controller.options.fwm > 0 ) {
		return " (" + OSApp.currentSession.controller.options.fwm + ")";
	}
	return "";
};

OSApp.Firmware.getHWVersion = function( hwv ) {
	if ( !hwv ) {
		if ( typeof OSApp.currentSession.controller.options === "object" && typeof OSApp.currentSession.controller.options.hwv !== "undefined" ) {
			hwv = OSApp.currentSession.controller.options.hwv;
		} else {
			return false;
		}
	}

	if ( typeof hwv === "string" ) {
		return hwv;
	} else {
		if ( hwv === 64 ) {
			return "OSPi";
		} else if ( hwv === 128 ) {
			return "OSBo";
		} else if ( hwv === 192 ) {
			return "Linux";
		} else if ( hwv === 255 ) {
			return "Demo";
		} else {
			return ( ( hwv / 10 >> 0 ) % 10 ) + "." + ( hwv % 10 );
		}
	}
};

OSApp.Firmware.getHWType = function() {
	if ( OSApp.Firmware.isOSPi() || typeof OSApp.currentSession.controller.options.hwt !== "number" || OSApp.currentSession.controller.options.hwt === 0 ) {
		return "";
	}

	if ( OSApp.currentSession.controller.options.hwt === 172 ) {
		return " - AC";
	} else if ( OSApp.currentSession.controller.options.hwt === 220 ) {
		return " - DC";
	} else if ( OSApp.currentSession.controller.options.hwt === 26 ) {
		return " - Latching";
	} else {
		return "";
	}
};

OSApp.Firmware.detectUnusedExpansionBoards = function() {
	if (
		typeof OSApp.currentSession.controller.options.dexp === "number" &&
		OSApp.currentSession.controller.options.dexp < 255 &&
		OSApp.currentSession.controller.options.dexp >= 0 &&
		OSApp.currentSession.controller.options.ext < OSApp.currentSession.controller.options.dexp
	) {
		OSApp.Notifications.addNotification( {
			title: OSApp.Language._( "Unused Expanders Detected" ),
			desc: OSApp.Language._( "Click here to enable all connected stations." ),
			on: function() {
				OSApp.Notifications.removeNotification( $( this ).parent() );
				OSApp.UIDom.changePage( "#os-options", {
					expandItem: "station"
				} );
				return false;
			}
		} );
	}
};

OSApp.Firmware.showUnifiedFirmwareNotification = function() {
	if ( !OSApp.Firmware.isOSPi() ) {
		return;
	}

	OSApp.Storage.get( "ignoreUnifiedFirmware", function( data ) {
		if ( data.ignoreUnifiedFirmware !== "1" ) {

			// Unable to access the device using it's public IP
			OSApp.Notifications.addNotification( {
				title: OSApp.Language._( "Unified firmware is now available" ),
				desc: OSApp.Language._( "Click here for more details" ),
				on: function() {
					window.open( "https://openthings.freshdesk.com/support/solutions/articles/5000631599",
						"_blank", "location=" + ( OSApp.currentDevice.isAndroid ? "yes" : "no" ) +
						",enableViewportScale=yes,toolbarposition=top,closebuttoncaption=" + OSApp.Language._( "Back" )
					);

					return false;
				},
				off: function() {
					OSApp.Storage.set( { "ignoreUnifiedFirmware": "1" } );
					return true;
				}
			} );
		}
	} );
};

OSApp.Firmware.getRebootReason = function( reason ) {
	var result = OSApp.Language._( "Unrecognised" ) + " (" + reason + ")";

	if ( reason in OSApp.Firmware.Constants.rebootReasons ) {
		result = OSApp.Language._( OSApp.Firmware.Constants.rebootReasons[ reason ] );
	}

	return result;
};

// ── OTA Firmware Update (via device /uc endpoint) ──────────────────────────

// Weekly update check interval (7 days in ms)
OSApp.Firmware.OTA_CHECK_INTERVAL = 6 * 60 * 60 * 1000;

// Cached update check result
OSApp.Firmware._otaCache = null;

OSApp.Firmware.getControllerOptions = function() {
	if ( OSApp.currentSession && OSApp.currentSession.controller && typeof OSApp.currentSession.controller.options === "object" ) {
		return OSApp.currentSession.controller.options;
	}

	return {};
};

OSApp.Firmware.getOTACurrentVersion = function() {
	var options = OSApp.Firmware.getControllerOptions();

	return {
		fwv: options.fwv || 0,
		fwm: options.fwm || 0
	};
};

OSApp.Firmware.isESP8266Controller = function() {
	var hwv = OSApp.Firmware.getControllerOptions().hwv || 0;
	return hwv > 0 && hwv < 40;
};

OSApp.Firmware.isDirectFirmwareUploadSupported = function() {
	var hwv = OSApp.Firmware.getControllerOptions().hwv || 0;
	return hwv > 0 && hwv < 64;
};

OSApp.Firmware.MIN_OTC_OTA_FWV = 227;

OSApp.Firmware.getControllerFwvNumber = function() {
	var fwv = OSApp.Firmware.getControllerOptions().fwv;

	if ( typeof fwv === "number" ) {
		return fwv;
	}

	if ( typeof fwv === "string" ) {
		if ( fwv.indexOf( "." ) !== -1 ) {
			var parts = fwv.split( "." );
			return ( parseInt( parts[ 0 ], 10 ) || 0 ) * 100 + ( parseInt( parts[ 1 ], 10 ) || 0 ) * 10 + ( parseInt( parts[ 2 ], 10 ) || 0 );
		}

		return parseInt( fwv, 10 ) || 0;
	}

	return 0;
};

OSApp.Firmware.isOTCOTAAllowed = function() {
	if ( !( OSApp.currentSession && OSApp.currentSession.token ) ) {
		return true;
	}

	if ( OSApp.Firmware.isOSPi() ) {
		return true;
	}

	return OSApp.Firmware.getControllerFwvNumber() >= OSApp.Firmware.MIN_OTC_OTA_FWV;
};

OSApp.Firmware.isNewerOTAVersion = function( data, curFwv, curFwm ) {
	if ( !data || typeof data !== "object" ) return false;
	return ( data.fw_version > curFwv ) ||
		( data.fw_version === curFwv && ( data.fw_minor || 0 ) > curFwm );
};

OSApp.Firmware.getVersionCatalogUrl = function() {
	var protocol = ( window.location.protocol === "https:" ) ? "https:" : "http:";
	return protocol + "//opensprinklershop.de/upgrade/versions.json";
};

OSApp.Firmware.compareCatalogVersions = function( a, b ) {
	var aFwv = Number( a && a.fw_version ) || 0;
	var aFwm = Number( a && a.fw_minor ) || 0;
	var bFwv = Number( b && b.fw_version ) || 0;
	var bFwm = Number( b && b.fw_minor ) || 0;

	if ( aFwv !== bFwv ) {
		return aFwv - bFwv;
	}

	return aFwm - bFwm;
};

OSApp.Firmware.sortCatalogVersionsDesc = function( versions ) {
	return ( versions || [] ).slice().sort( function( a, b ) {
		return OSApp.Firmware.compareCatalogVersions( b, a );
	} );
};

OSApp.Firmware.buildOTAUpdateRequest = function( extraParams ) {
	var cache = OSApp.Firmware._otaCache || {};
	var request = "/uu?pw=";
	var extra = extraParams || "";

	// A cached checksum is only valid for the cached binary URL. When the caller
	// overrides a URL via extraParams (e.g. installing an older version), the
	// firmware reads the FIRST matching param, so a stale cache SHA would be
	// verified against the override binary and always fail. Skip any cache value
	// that extraParams overrides, and only emit a SHA together with its own URL.
	var overrides = function( key ) {
		return new RegExp( "[&?]" + key + "=" ).test( extra );
	};

	if ( OSApp.Firmware.isESP8266Controller() ) {
		if ( cache.esp8266_url && !overrides( "fu" ) ) {
			// ESP8266 download path: use plain HTTP to avoid TLS memory issues.
			request += "&fu=" + encodeURIComponent( String( cache.esp8266_url ).replace( /^https:\/\//i, "http://" ) );
		}
	} else {
		if ( cache.zigbee_url && !overrides( "zu" ) ) {
			request += "&zu=" + encodeURIComponent( cache.zigbee_url );
			if ( cache.zigbee_sha256 && !overrides( "zs" ) ) {
				request += "&zs=" + encodeURIComponent( cache.zigbee_sha256 );
			}
		}
		if ( cache.matter_url && !overrides( "mu" ) ) {
			request += "&mu=" + encodeURIComponent( cache.matter_url );
			if ( cache.matter_sha256 && !overrides( "ms" ) ) {
				request += "&ms=" + encodeURIComponent( cache.matter_sha256 );
			}
		}
	}

	if ( extra ) {
		request += extra;
	}

	return request;
};

OSApp.Firmware.buildOTACacheEntry = function( data ) {
	var current = OSApp.Firmware.getOTACurrentVersion();
	return {
		timestamp: Date.now(),
		controllerFwv: current.fwv,
		controllerFwm: current.fwm,
		data: data
	};
};

OSApp.Firmware.buildOTACacheFromCatalogEntry = function( entry ) {
	var current = OSApp.Firmware.getOTACurrentVersion();
	return {
		status: 2,
		fw_version: entry.fw_version,
		fw_minor: entry.fw_minor,
		cur_version: current.fwv,
		cur_minor: current.fwm,
		versions_url: OSApp.Firmware.getVersionCatalogUrl(),
		changelog: entry.changelog || "",
		available: 1,
		zigbee_url: entry.zigbee_url || "",
		matter_url: entry.matter_url || "",
		esp8266_url: entry.esp8266_url || "",
		zigbee_sha256: entry.zigbee_sha256 || "",
		matter_sha256: entry.matter_sha256 || "",
		esp8266_sha256: entry.esp8266_sha256 || ""
	};
};

OSApp.Firmware.getLatestCatalogUpdate = function( versions ) {
	var current = OSApp.Firmware.getOTACurrentVersion();
	var orderedVersions = OSApp.Firmware.sortCatalogVersionsDesc( versions );
	var newest = null;

	$.each( orderedVersions, function( _, version ) {
		if ( OSApp.Firmware.isNewerOTAVersion( version, current.fwv, current.fwm ) ) {
			newest = version;
			return false;
		}
	} );

	return newest;
};

OSApp.Firmware.getCatalogEntryForVersion = function( versions, fwv, fwm ) {
	var found = null;

	$.each( versions || [], function( _, version ) {
		if ( version.fw_version === fwv && ( version.fw_minor || 0 ) === ( fwm || 0 ) ) {
			found = version;
			return false;
		}
	} );

	return found;
};

OSApp.Firmware.buildCatalogOTAState = function( versions ) {
	var orderedVersions = OSApp.Firmware.sortCatalogVersionsDesc( versions );
	var current = OSApp.Firmware.getOTACurrentVersion();
	var newest = OSApp.Firmware.getLatestCatalogUpdate( orderedVersions );
	var currentEntry = OSApp.Firmware.getCatalogEntryForVersion( orderedVersions, current.fwv, current.fwm );
	var displayEntry = newest || currentEntry || ( orderedVersions.length ? orderedVersions[ 0 ] : null ) || {};

	return {
		status: newest ? 2 : 3,
		fw_version: displayEntry.fw_version || current.fwv,
		fw_minor: displayEntry.fw_minor || current.fwm,
		cur_version: current.fwv,
		cur_minor: current.fwm,
		versions_url: OSApp.Firmware.getVersionCatalogUrl(),
		changelog: displayEntry.changelog || "",
		available: newest ? 1 : 0,
		zigbee_url: displayEntry.zigbee_url || "",
		matter_url: displayEntry.matter_url || "",
		esp8266_url: displayEntry.esp8266_url || "",
		zigbee_sha256: displayEntry.zigbee_sha256 || "",
		matter_sha256: displayEntry.matter_sha256 || "",
		esp8266_sha256: displayEntry.esp8266_sha256 || "",
		current_entry: currentEntry || null,
		latest_entry: orderedVersions.length ? orderedVersions[ 0 ] : null
	};
};

/**
 * Check the device for firmware updates via REST API /uc endpoint.
 * Stores result in localStorage with timestamp; re-checks after OTA_CHECK_INTERVAL.
 * Returns a promise that resolves with the update check data or null.
 */
OSApp.Firmware.checkOTAUpdate = function( forceCheck ) {
	var defer = $.Deferred();
	var current = OSApp.Firmware.getOTACurrentVersion();

	if ( !OSApp.Firmware.isDirectFirmwareUploadSupported() ) {
		defer.resolve( null );
		return defer.promise();
	}

	// Check localStorage cache first (unless forced)
	if ( !forceCheck ) {
		var cached = OSApp.Storage.getItemSync( "otaUpdateCheck" );
		if ( cached ) {
			try {
				cached = JSON.parse( cached );
				if ( cached.timestamp &&
					 cached.controllerFwv === current.fwv &&
					 cached.controllerFwm === current.fwm &&
					 ( Date.now() - cached.timestamp ) < OSApp.Firmware.OTA_CHECK_INTERVAL ) {
					OSApp.Firmware._otaCache = cached.data;
					defer.resolve( cached.data );
					return defer.promise();
				}
			} catch {
				// Invalid cache, re-check
			}
		}
	}

	var finalizeResult = function( data ) {
		OSApp.Firmware._otaCache = data;
		OSApp.Storage.setItemSync( "otaUpdateCheck", JSON.stringify( OSApp.Firmware.buildOTACacheEntry( data ) ) );
		defer.resolve( data );
	};

	OSApp.Firmware.getVersionCatalog().then( function( versions ) {
		if ( versions && versions.length ) {
			finalizeResult( OSApp.Firmware.buildCatalogOTAState( versions ) );
		} else {
			finalizeResult( {
				status: 3,
				fw_version: current.fwv,
				fw_minor: current.fwm,
				cur_version: current.fwv,
				cur_minor: current.fwm,
				versions_url: OSApp.Firmware.getVersionCatalogUrl(),
				changelog: "",
				available: 0
			} );
		}
	} );

	return defer.promise();
};

/**
 * Get the firmware version info string for display.
 * Returns HTML showing current firmware version and update status.
 */
OSApp.Firmware.getOTAInfoHTML = function() {
	var fwv = OSApp.Firmware.getOSVersion();
	var fwm = OSApp.Firmware.getOSMinorVersion();
	var feature = "";
	if ( OSApp.currentSession.controller && OSApp.currentSession.controller.options && OSApp.currentSession.controller.options.feature ) {
		feature = " - " + OSApp.currentSession.controller.options.feature;
	}

	var html = "<td colspan='13' style='padding: 6px 4px;'>" +
		"<div style='display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 4px;'>" +
		"<span><strong>" + OSApp.Language._( "Firmware" ) + ":</strong> " + fwv + fwm + feature + "</span>";

	var cache = OSApp.Firmware._otaCache;
	if ( cache ) {
		var curFwv = OSApp.currentSession.controller.options.fwv || 0;
		var curFwm = OSApp.currentSession.controller.options.fwm || 0;
		var hasNewerVersion = ( cache.available === 1 ) &&
			( cache.fw_version > curFwv || ( cache.fw_version === curFwv && ( cache.fw_minor || 0 ) > curFwm ) );

		if ( hasNewerVersion ) {
			html += "<a href='#' class='ota-update-btn ui-btn ui-btn-inline ui-mini ui-btn-b ui-corner-all' style='margin:0;'>" +
				OSApp.Language._( "Update available" ) + ": " +
				OSApp.Firmware.getOSVersion( cache.fw_version ) + " (" + cache.fw_minor + ")" +
				"</a>";
		} else {
			html += "<span style='color: green; font-size: 0.85em;'>&#10003; " + OSApp.Language._( "Up to date" ) + "</span>" +
				" <a href='#' class='ota-manage-btn ui-btn ui-btn-inline ui-mini ui-corner-all' style='margin:0;'>" +
				OSApp.Language._( "Manage" ) + "</a>";
		}
	}

	html += "</div></td>";
	return html;
};

/**
 * Poll update progress after starting an OTA upgrade.
 * Shows a loading overlay with progress.
 *
 * The ESP32-C5 two-phase OTA reboots the device several times (free-RAM reboot,
 * phase-1 -> phase-2 reboot, final reboot). During each reboot the device is
 * unreachable, and it reports transient REBOOTING_OTA (14) / REBOOTING_PHASE2 (13)
 * states which are NOT failures. We therefore: treat only real error codes
 * (9,10,11,12,15) as failure, keep polling through reboot/offline windows, and
 * wait for the device to come back online at the end.
 */
OSApp.Firmware.pollOTAProgress = function( popup ) {
	var ST = (OSApp.ESP32Mode && OSApp.ESP32Mode.OTA_STATUS) || {};
	var failCount = 0;
	var maxFails = 60; // 60 × 2s = 120s tolerance per offline/reboot window
	var lastProgress = 0;
	var reconnectStarted = false;

	var setText = function( txt, color ) {
		if ( popup && popup.find ) {
			popup.find( ".ota-progress-text" ).text( txt ).css( "color", color || "" );
		}
	};
	var setBar = function( pct ) {
		if ( popup && popup.find ) {
			popup.find( ".ota-progress-bar" ).css( "width", pct + "%" );
		}
	};
	var isError = function( status ) {
		return status === ST.ERROR_NETWORK || status === ST.ERROR_PARSE ||
			status === ST.ERROR_FLASH_ZIGBEE || status === ST.ERROR_FLASH_MATTER ||
			status === ST.ERROR_LOW_MEMORY;
	};

	// Final step: device performs its last reboot; wait until it answers again.
	var startReconnectWait = function() {
		if ( reconnectStarted ) { return; }
		reconnectStarted = true;
		clearInterval( pollTimer );
		setBar( 95 );
		setText( OSApp.Language._( "Waiting for device to come back online..." ) );

		// After OTA the device may have reset the password to default — alternate
		// between the session password and the default on each probe.
		var originalPass = OSApp.currentSession.pass;
		var defaultPass = md5( "opendoor" );
		var seconds = 0;
		var probeCount = 0;
		var pending = false;

		var reconnectTimer = setInterval( function() {
			seconds += 3;
			setText( OSApp.Language._( "Waiting for device to restart..." ) + " (" + seconds + "s)" );
			if ( pending ) { return; }
			pending = true;
			probeCount++;
			var tryPass = ( probeCount % 2 === 1 ) ? originalPass : defaultPass;
			OSApp.Firmware.probeDevice( tryPass, "/jo", 5000 ).done( function( data ) {
				pending = false;
				if ( !data ) { return; }
				clearInterval( reconnectTimer );
				OSApp.currentSession.pass = tryPass;
				setBar( 100 );
				setText( OSApp.Language._( "Update complete! Rebooting..." ) );

				// Update last_ui_version based on the new firmware version before closing the
				// popup. This prevents a stale pre-OTA cached value from being used when
				// routeToVersion falls back because the device is briefly unreachable.
				var fwv = data.fwv, fwm = data.fwm;
				var navigateAfterClose = function( shouldNavigate ) {
					setTimeout( function() {
						if ( popup ) { popup.popup( "close" ); }
						OSApp.Errors.showError( OSApp.Language._( "Firmware updated. Device is rebooting..." ) );
						OSApp.Storage.setItemSync( "otaUpdateCheck", "" );
						OSApp.Firmware._otaCache = null;
						if ( shouldNavigate && OSApp.Sites && typeof OSApp.Sites.routeToVersion === "function" ) {
							OSApp.Storage.get( [ "sites", "current_site" ], function( stored ) {
								var sites = OSApp.Sites.parseSites( stored.sites );
								var currentSite = stored.current_site;
								if ( currentSite && sites[ currentSite ] ) {
									OSApp.Sites.routeToVersion( currentSite, sites[ currentSite ] );
								}
							} );
						}
					}, 2000 );
				};

				if ( fwv && OSApp.Sites && typeof OSApp.Sites.mapFirmwareToUIVersion === "function" ) {
					$.ajax( {
						url: "versions.json",
						type: "GET",
						dataType: "json",
						timeout: 3000
					} ).then( function( vData ) {
						var versions = ( vData && Array.isArray( vData.versions ) ) ? vData.versions : [];
						var targetVersion = OSApp.Sites.mapFirmwareToUIVersion( fwv, versions, fwm );
						if ( targetVersion ) {
							localStorage.setItem( "last_ui_version", targetVersion );
						}
						navigateAfterClose( targetVersion );
					}, function() {
						// versions.json unavailable — still trigger routeToVersion so it can
						// probe the device for the correct version itself.
						navigateAfterClose( true );
					} );
				} else {
					navigateAfterClose( null );
				}
			} ).fail( function() {
				pending = false;
				if ( seconds >= 120 ) {
					clearInterval( reconnectTimer );
					setText( OSApp.Language._( "Device rebooting \u2014 reconnect when ready" ), "#FF9800" );
				}
			} );
		}, 3000 );
	};

	var pollTimer = setInterval( function() {
		OSApp.Firmware.sendToOS( "/us?pw=", "json" ).done( function( data ) {
			if ( !data ) { return; }
			failCount = 0;
			var status = data.status;
			lastProgress = Math.max( lastProgress, data.progress || 0 );
			setText( data.message || "" );
			setBar( lastProgress );

			if ( status === ST.DONE ) {
				startReconnectWait();
			} else if ( status === ST.REBOOTING_PHASE2 || status === ST.REBOOTING_OTA ) {
				// Transient reboot states — not a failure. Keep polling.
				setText( data.message || OSApp.Language._( "Rebooting..." ) );
			} else if ( isError( status ) ) {
				clearInterval( pollTimer );
				setText( OSApp.Language._( "Update failed" ) + ": " + ( data.message || "" ), "red" );
			}
		} ).fail( function() {
			// Device unreachable — almost certainly a mid-OTA reboot. Do NOT give
			// up: keep polling; failCount resets as soon as the device answers.
			failCount++;
			if ( lastProgress >= 90 ) {
				startReconnectWait();
				return;
			}
			setText( OSApp.Language._( "Waiting for device to restart..." ) + " (" + ( failCount * 2 ) + "s)" );
			if ( failCount >= maxFails ) {
				clearInterval( pollTimer );
				setText( OSApp.Language._( "Device rebooting \u2014 reconnect when ready" ), "#FF9800" );
			}
		} );
	}, 2000 );
};

/**
 * Start the OTA firmware update on the device.
 */
OSApp.Firmware.startOTAUpdate = function( popup ) {
	var request = OSApp.Firmware.buildOTAUpdateRequest();

	OSApp.Firmware.sendToOS( request, "json" ).then(
		function( data ) {
			if ( data && data.result === 1 ) {
				if ( popup && popup.find ) {
					popup.find( ".ota-actions" ).hide();
					popup.find( ".ota-progress" ).show();
				}
				OSApp.Firmware.pollOTAProgress( popup );
			} else {
				OSApp.Errors.showError( data && data.message ? data.message : OSApp.Language._( "Failed to start update" ) );
			}
		},
		function() {
			OSApp.Errors.showError( OSApp.Language._( "Failed to start update" ) );
		}
	);
};

/**
 * Fetch the version catalog (versions.json) from the upgrade server.
 * Returns a promise resolving with the array of version entries.
 */
OSApp.Firmware.getVersionCatalog = function() {
	var defer = $.Deferred();
	var manifestUrl = OSApp.Firmware.getVersionCatalogUrl();

	// cache: false — the upgrade host serves versions.json with a 30-day
	// Cache-Control, so a plain GET kept showing the previous release as
	// "up to date" until the browser cache expired.
	$.ajax( { url: manifestUrl, dataType: "json", cache: false, timeout: 15000 } ).done( function( data ) {
		if ( $.isArray( data ) ) {
			defer.resolve( data );
		} else {
			defer.resolve( [] );
		}
	} ).fail( function() {
		defer.resolve( [] );
	} );

	return defer.promise();
};

/**
 * Show OTA update/reinstall/downgrade popup.
 * mode: "update" | "manage" | "downgrade"
 */
OSApp.Firmware.showOTAPopup = function() {
	var cache = OSApp.Firmware._otaCache;
	var curVersion = OSApp.Firmware.getOSVersion();
	var curMinor = OSApp.Firmware.getOSMinorVersion();
	var curFwv = OSApp.currentSession.controller.options.fwv || 0;
	var curFwm = OSApp.currentSession.controller.options.fwm || 0;

	var popupHtml =
		"<div data-role='popup' class='modal' data-theme='a' id='ota-popup'>" +
		"<div data-role='header' data-theme='b'>" +
		"<a href='#' data-rel='back' data-role='button' data-theme='a' data-icon='delete' data-iconpos='notext' class='ui-btn-right'>" + OSApp.Language._( "close" ) + "</a>" +
		"<h1>" + OSApp.Language._( "Firmware Update" ) + "</h1>" +
		"</div>" +
		"<div class='ui-content' style='padding: 15px; min-width: 280px;'>" +
		"<p><strong>" + OSApp.Language._( "Current Version" ) + ":</strong> " + curVersion + curMinor + "</p>";

	if ( cache && cache.available === 1 ) {
		popupHtml += "<p><strong>" + OSApp.Language._( "Available" ) + ":</strong> " +
			OSApp.Firmware.getOSVersion( cache.fw_version ) + " (" + cache.fw_minor + ")</p>";
	}

	// Changelog
	if ( cache && cache.changelog ) {
		popupHtml += OSApp.Firmware.renderChangelog( cache.changelog, true );
	}

	// Action buttons
	popupHtml += "<div class='ota-actions'>";

	if ( cache && cache.available === 1 ) {
		popupHtml += "<a href='#' class='ota-do-update ui-btn ui-btn-b ui-corner-all ui-shadow' style='margin: 5px 0;'>" +
			OSApp.Language._( "Update Now" ) + "</a>";
	}

	popupHtml += "<a href='#' class='ota-reinstall ui-btn ui-corner-all ui-shadow' style='margin: 5px 0;'>" +
		OSApp.Language._( "Reinstall Current Version" ) + "</a>";

	popupHtml += "<a href='#' class='ota-show-downgrade ui-btn ui-corner-all ui-shadow' style='margin: 5px 0;'>" +
		OSApp.Language._( "Install Previous Version" ) + "...</a>";

	popupHtml += "</div>";

	// Downgrade section (hidden initially)
	popupHtml += "<div class='ota-downgrade-section' style='display: none; margin-top: 10px;'>" +
		"<label for='ota-version-select'><strong>" + OSApp.Language._( "Select Version" ) + ":</strong></label>" +
		"<select id='ota-version-select' data-mini='true'>" +
		"<option value=''>" + OSApp.Language._( "Loading versions..." ) + "</option>" +
		"</select>" +
		"<div class='ota-version-changelog ota-changelog-scrollbox ota-changelog-large' style='display: none;'></div>" +
		"<a href='#' class='ota-do-downgrade ui-btn ui-btn-b ui-corner-all ui-shadow' style='margin: 5px 0; display: none;'>" +
		OSApp.Language._( "Install Selected Version" ) + "</a>" +
		"</div>";

	// Progress section (hidden initially)
	popupHtml += "<div class='ota-progress' style='display: none; margin-top: 10px;'>" +
		"<div style='background: #eee; border-radius: 4px; overflow: hidden; height: 20px;'>" +
		"<div class='ota-progress-bar' style='background: #4CAF50; height: 100%; width: 0%; transition: width 0.3s;'></div>" +
		"</div>" +
		"<p class='ota-progress-text center' style='margin-top: 5px;'>" + OSApp.Language._( "Starting update..." ) + "</p>" +
		"</div>";

	popupHtml += "</div></div>";

	var popup = $( popupHtml );

	// Update button
	popup.find( ".ota-do-update" ).on( "click", function() {
		OSApp.Firmware.startOTAUpdate( popup );
		return false;
	} );

	// Reinstall button — refresh device-side manifest cache first, then start update
	popup.find( ".ota-reinstall" ).on( "click", function() {
		popup.find( ".ota-actions" ).hide();
		popup.find( ".ota-progress" ).show();
		popup.find( ".ota-progress-text" ).text( OSApp.Language._( "Checking for update..." ) );
		OSApp.Firmware.checkOTAUpdate( true ).then( function() {
			OSApp.Firmware.startOTAUpdate( popup );
		}, function() {
			OSApp.Errors.showError( OSApp.Language._( "Failed to connect to update server" ) );
			popup.find( ".ota-progress" ).hide();
			popup.find( ".ota-actions" ).show();
		} );
		return false;
	} );

	// Show downgrade section
	popup.find( ".ota-show-downgrade" ).on( "click", function() {
		var $btn = $( this );
		var $section = popup.find( ".ota-downgrade-section" );

		if ( $section.is( ":visible" ) ) {
			$section.slideUp();
			return false;
		}

		$section.slideDown();
		$btn.text( OSApp.Language._( "Install Previous Version" ) + " ▼" );

		// Fetch version catalog
		OSApp.Firmware.getVersionCatalog().then( function( versions ) {
			var $select = popup.find( "#ota-version-select" );
			$select.empty();
			$select.append( "<option value=''>" + OSApp.Language._( "Select a version..." ) + "</option>" );

			$.each( versions, function( i, v ) {
				var vStr = OSApp.Firmware.getOSVersion( v.fw_version ) + " (" + v.fw_minor + ")";
				var isCurrent = ( v.fw_version === curFwv && v.fw_minor === curFwm );
				$select.append(
					"<option value='" + i + "'" + ( isCurrent ? " disabled" : "" ) + ">" +
					vStr + ( v.date ? " — " + v.date : "" ) +
					( isCurrent ? " [" + OSApp.Language._( "current" ) + "]" : "" ) +
					"</option>"
				);
			} );

			try { $select.selectmenu( "refresh" ); } catch { /* ignore */ }

			// On version select — show changelog and install button
			$select.off( "change.ota" ).on( "change.ota", function() {
				var idx = parseInt( $( this ).val(), 10 );
				if ( isNaN( idx ) || !versions[ idx ] ) {
					popup.find( ".ota-version-changelog" ).hide();
					popup.find( ".ota-do-downgrade" ).hide();
					return;
				}
				var selected = versions[ idx ];
				if ( selected.changelog ) {
					popup.find( ".ota-version-changelog" )
						.html( OSApp.Firmware.renderChangelogHtml( selected.changelog ) )
						.scrollTop( 0 )
						.show();
				} else {
					popup.find( ".ota-version-changelog" ).hide();
				}
				popup.find( ".ota-do-downgrade" ).show();
				popup.find( ".ota-do-downgrade" ).data( "version", selected );
			} );
		} );

		return false;
	} );

	// Downgrade install button — send custom URLs to device
	popup.find( ".ota-do-downgrade" ).on( "click", function() {
		var selected = $( this ).data( "version" );
		if ( !selected ) return false;

		var vStr = OSApp.Firmware.getOSVersion( selected.fw_version ) + " (" + selected.fw_minor + ")";

		// Confirm downgrade
		if ( !confirm( OSApp.Language._( "Install firmware version" ) + " " + vStr + "?\n\n" +
			OSApp.Language._( "This will overwrite the current firmware." ) ) ) {
			return false;
		}

		// Use the /uu endpoint; the device will flash from manifest URLs.
		// For downgrade we need to temporarily update the device's cached manifest
		// Since the device /uu uses the cached manifest from /uc, we trigger a
		// fresh install — the "reinstall" approach works via the /uu endpoint.
		// For versioned installs, we call /uu which uses the latest manifest.
		// TODO: When firmware supports custom URL parameter on /uu, use it.
		// For now, downgrades require the server manifest to point to the desired version.
		OSApp.Errors.showError( OSApp.Language._( "Downgrade requires firmware support for custom URLs. Feature coming soon." ) );
		return false;
	} );

	OSApp.UIDom.openPopup( popup );
};

/**
 * Initialize OTA update check — called from site connection.
 * Checks the device for updates (weekly) and caches the result.
 */
OSApp.Firmware.initOTACheck = function() {
	if ( !OSApp.Firmware.isDirectFirmwareUploadSupported() ) return;
	if ( !OSApp.Firmware.isOTCOTAAllowed() ) return;

	OSApp.Firmware.checkOTAUpdate( false ).then( function( data ) {
		if ( !data || data.available !== 1 ) return;

		// Guard against stale localStorage cache: verify the reported version
		// is actually newer than the currently running firmware.
		var curFwv = OSApp.currentSession.controller.options.fwv || 0;
		var curFwm = OSApp.currentSession.controller.options.fwm || 0;
		var isNewer = ( data.fw_version > curFwv ) ||
		              ( data.fw_version === curFwv && ( data.fw_minor || 0 ) > curFwm );
		if ( !isNewer ) return;

		OSApp.Notifications.addNotification( {
			title: OSApp.Language._( "Firmware update available" ) + ": " +
				OSApp.Firmware.getOSVersion( data.fw_version ) + " (" + data.fw_minor + ")",
			on: function() {
				OSApp.Notifications.removeNotification( $( this ).parent() );
				if ( OSApp.ESP32Mode && typeof OSApp.ESP32Mode.startOnlineUpdateFlow === "function" ) {
					OSApp.ESP32Mode.startOnlineUpdateFlow();
				}
				return false;
			}
		} );
	} );
};

// Render a release changelog (Markdown subset: "### heading", "- item", **bold**, `code`)
// as escaped HTML. The boilerplate before the first heading (binary list, release link) is dropped.
OSApp.Firmware.renderChangelogHtml = function( changelog ) {
	var text = String( changelog || "" ).replace( /\r\n?/g, "\n" ),
		firstHeading = text.search( /^#{1,6}\s/m ),
		esc = function( s ) {
			return s.replace( /&/g, "&amp;" ).replace( /</g, "&lt;" ).replace( />/g, "&gt;" )
				.replace( /"/g, "&quot;" ).replace( /'/g, "&#39;" );
		},
		inline = function( s ) {
			return esc( s )
				.replace( /`([^`]+)`/g, "<code>$1</code>" )
				.replace( /\*\*([^*]+(?:\*(?!\*)[^*]*)*)\*\*/g, "<b>$1</b>" );
		},
		html = "",
		inList = false,
		item = null,
		para = null,
		flush = function() {
			if ( item !== null ) {
				html += "<li>" + inline( item ) + "</li>";
				item = null;
			}
			if ( para !== null ) {
				html += "<p>" + inline( para ) + "</p>";
				para = null;
			}
		},
		closeList = function() {
			flush();
			if ( inList ) {
				html += "</ul>";
				inList = false;
			}
		};

	if ( firstHeading > 0 ) {
		text = text.substring( firstHeading );
	}

	text.split( "\n" ).forEach( function( line ) {
		var m;
		if ( ( m = /^#{1,6}\s+(.*)$/.exec( line ) ) ) {
			closeList();
			html += "<div class='ota-changelog-heading'>" + inline( m[ 1 ] ) + "</div>";
		} else if ( ( m = /^\s*[-*]\s+(.*)$/.exec( line ) ) ) {
			flush();
			if ( !inList ) {
				html += "<ul>";
				inList = true;
			}
			item = m[ 1 ];
		} else if ( !line.trim() ) {
			flush();
		} else if ( item !== null ) {
			item += " " + line.trim();
		} else {
			if ( inList ) {
				closeList();
			}
			para = ( para === null ? "" : para + " " ) + line.trim();
		}
	} );
	closeList();

	return "<div class='ota-changelog-body'>" + html + "</div>";
};

// Scrollable changelog box; large = main update dialog, otherwise compact list snippet
OSApp.Firmware.renderChangelog = function( changelog, large ) {
	if ( !changelog ) {
		return "";
	}
	return "<div class='ota-changelog-scrollbox" + ( large ? " ota-changelog-large" : "" ) + "'>" +
		OSApp.Firmware.renderChangelogHtml( changelog ) + "</div>";
};
