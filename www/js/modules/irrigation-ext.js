/* global $ */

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

// Pages for the irrigation extensions of firmware 2.4.0(231) and later
// (ESP32 and OSPi only): water balance per zone (/wb), leak detection (/lk),
// crop steering (/cg) and water use per station (/fs).
//
// Every endpoint answers with its configuration plus the current state and
// takes the whole configuration as one URL-encoded "json" parameter.

var OSApp = OSApp || {};
OSApp.IrrigationExt = OSApp.IrrigationExt || {};

// --- Configuration keys (everything else in a reply is state) ---
OSApp.IrrigationExt.WB_KEYS = [ "en", "et0", "rain", "temp", "reff", "et0d" ];
OSApp.IrrigationExt.WB_ZONE_KEYS = [ "sid", "kc", "pr", "area", "fc", "wp", "root", "mad", "eff", "max", "sn", "sw" ];
OSApp.IrrigationExt.WB_ZONE_DEFAULTS = { sid: 0, kc: 1, pr: 0, area: 0, fc: 30, wp: 12, root: 200, mad: 50, eff: 80, max: 100, sn: 0, sw: 100 };
OSApp.IrrigationExt.LK_KEYS = [ "en", "act", "ithr", "idly", "iwin", "hi", "lo", "ddly", "hold" ];

// "str" (strategy), "dbl"/"dbh" (overnight dryback band) and "fmax" (shots of
// a fill-up run) came with the crop steering main page; older firmware does
// not send them. The band has no fixed default: left out, the firmware takes
// the one of the strategy, so it is always sent when it is known.
OSApp.IrrigationExt.CG_ZONE_KEYS = [ "sid", "sn", "ec", "stale", "p1", "p2", "p3", "vt", "vm", "shot", "gap", "max", "ecm", "ecb", "str", "dbl", "dbh", "fmax" ];
OSApp.IrrigationExt.CG_ZONE_DEFAULTS = { sid: 0, sn: 0, ec: 0, stale: 1800, p1: 480, p2: 660, p3: 960, vt: 45, vm: 40, shot: 30, gap: 900, max: 20, ecm: 0, ecb: 25, str: 0, fmax: 6 };

// --- State ---
OSApp.IrrigationExt._probeKey = null;
OSApp.IrrigationExt._supported = false;
OSApp.IrrigationExt._timer = null;
OSApp.IrrigationExt._useRange = 30;

// ============================================================================
// Helpers
// ============================================================================

OSApp.IrrigationExt.esc = function( text ) {
	return $( "<span>" ).text( text === undefined || text === null ? "" : String( text ) ).html().replace( /'/g, "&#39;" ).replace( /"/g, "&quot;" );
};

OSApp.IrrigationExt.num = function( value, digits ) {
	var n = Number( value );
	if ( value === undefined || value === null || value === "" || isNaN( n ) ) {
		return "--";
	}
	return OSApp.Utils.formatNumber( n, { maximumFractionDigits: typeof digits === "number" ? digits : 2 } );
};

OSApp.IrrigationExt.parseNum = function( value ) {
	var n = parseFloat( String( value === undefined || value === null ? "" : value ).replace( ",", "." ) );
	return isNaN( n ) ? null : n;
};

OSApp.IrrigationExt.pick = function( source, keys, defaults ) {
	var out = {},
		i;

	for ( i = 0; i < keys.length; i++ ) {
		if ( source && typeof source[ keys[ i ] ] !== "undefined" ) {
			out[ keys[ i ] ] = source[ keys[ i ] ];
		} else if ( defaults && typeof defaults[ keys[ i ] ] !== "undefined" ) {
			out[ keys[ i ] ] = defaults[ keys[ i ] ];
		}
	}
	return out;
};

// Minutes after midnight <-> "HH:MM"
OSApp.IrrigationExt.minToHHMM = function( minutes ) {
	minutes = Math.max( 0, Math.min( 1439, parseInt( minutes, 10 ) || 0 ) );
	var h = Math.floor( minutes / 60 ),
		m = minutes % 60;
	return ( h < 10 ? "0" : "" ) + h + ":" + ( m < 10 ? "0" : "" ) + m;
};

OSApp.IrrigationExt.hhmmToMin = function( text ) {
	var match = /^\s*(\d{1,2}):(\d{2})/.exec( String( text || "" ) );
	if ( !match ) {
		return null;
	}
	var h = parseInt( match[ 1 ], 10 ),
		m = parseInt( match[ 2 ], 10 );
	if ( h > 23 || m > 59 ) {
		return null;
	}
	return h * 60 + m;
};

// Controller time stamps are local device time stored as if it were UTC
OSApp.IrrigationExt.formatDeviceTime = function( epoch ) {
	if ( !epoch ) {
		return "--";
	}
	var d = new Date( epoch * 1000 ),
		local = new Date( d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes() ),
		options = { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: !OSApp.uiState.is24Hour };

	try {
		return local.toLocaleString( OSApp.Utils.getNumberLocale(), options );
	} catch {
		return local.toLocaleString( undefined, options );
	}
};

OSApp.IrrigationExt.formatDuration = function( seconds ) {
	seconds = Math.max( 0, parseInt( seconds, 10 ) || 0 );
	if ( seconds === 0 ) {
		return "0s";
	}
	return OSApp.Dates.dhms2str( OSApp.Dates.sec2dhms( seconds ) );
};

OSApp.IrrigationExt.stationName = function( sid ) {
	var names = OSApp.currentSession.controller && OSApp.currentSession.controller.stations ? OSApp.currentSession.controller.stations.snames : null;
	if ( names && typeof names[ sid ] === "string" && names[ sid ] !== "" ) {
		return OSApp.IrrigationExt.esc( names[ sid ] );
	}
	return "S" + ( sid + 1 < 10 ? "0" : "" ) + ( sid + 1 );
};

OSApp.IrrigationExt.hasFlowSensor = function() {
	var options = OSApp.currentSession.controller ? OSApp.currentSession.controller.options : null;
	return !!options && options.sn1t === 2;
};

OSApp.IrrigationExt.getSensors = function() {
	return ( OSApp.Analog && Array.isArray( OSApp.Analog.analogSensors ) ) ? OSApp.Analog.analogSensors : [];
};

OSApp.IrrigationExt.getSensor = function( nr ) {
	var sensors = OSApp.IrrigationExt.getSensors(),
		i;

	for ( i = 0; i < sensors.length; i++ ) {
		if ( sensors[ i ].nr === nr ) {
			return sensors[ i ];
		}
	}
	return null;
};

OSApp.IrrigationExt.sensorName = function( nr ) {
	var sensor = OSApp.IrrigationExt.getSensor( nr );
	if ( !nr ) {
		return OSApp.Language._( "None" );
	}
	return sensor ? OSApp.IrrigationExt.esc( sensor.name ) : OSApp.Language._( "Sensor" ) + " " + nr;
};

// Load the sensor list once (the pickers need it); always resolves
// Loaded before a page of this group is drawn: the sensors and the station
// images of the station list
OSApp.IrrigationExt.loadSensors = function() {
	var defer = $.Deferred();

	if ( !OSApp.Analog || !OSApp.Analog.checkAnalogSensorAvail() || OSApp.IrrigationExt.getSensors().length ) {
		defer.resolve();
	} else {
		OSApp.Analog.updateAnalogSensor().always( function() {
			defer.resolve();
		} );
	}
	return $.when( defer.promise(), OSApp.IrrigationExt.loadStationImages() );
};

// Station images as the station list keeps them (sites[ site ].images, base64 JPEG)
OSApp.IrrigationExt._images = {};

OSApp.IrrigationExt.loadStationImages = function() {
	var defer = $.Deferred(),
		site = ( OSApp.currentSession && OSApp.currentSession.currentSite ) || "default";

	try {
		OSApp.Storage.get( "sites", function( data ) {
			var sites = OSApp.Sites.parseSites( data && data.sites ) || {},
				images = sites[ site ] && sites[ site ].images;

			OSApp.IrrigationExt._images = images && typeof images === "object" ? images : {};
			defer.resolve();
		} );
	} catch {
		defer.resolve();
	}
	return defer.promise();
};

// The image of a station as <img>, "" when it has none
OSApp.IrrigationExt.stationImageHtml = function( sid ) {
	var image = OSApp.IrrigationExt._images[ sid ];

	return typeof image === "string" && image ?
		"<img class='irx-zone-img' alt='' src='data:image/jpeg;base64," + image + "'>" : "";
};

// Send a request to one of the extension endpoints. Resolves with the section
// object; rejects on connection errors, on plain text ("page not found" from
// older firmware) and on firmware error codes. "options" go to
// OSApp.Firmware.sendToOS() (timeout, rawResult, noRetry).
OSApp.IrrigationExt.request = function( endpoint, params, options ) {
	var dest = "/" + endpoint + "?pw=",
		key;

	params = params || {};
	for ( key in params ) {
		if ( Object.prototype.hasOwnProperty.call( params, key ) ) {
			dest += "&" + key + "=" + encodeURIComponent( params[ key ] );
		}
	}

	return OSApp.Firmware.sendToOS( dest, "text", options ).then( function( data ) {
		if ( typeof data === "string" ) {
			try {
				data = JSON.parse( data );
			} catch {
				return $.Deferred().reject( data );
			}
		}
		if ( !data || typeof data !== "object" || ( typeof data.result === "number" && data.result !== 1 ) ) {
			return $.Deferred().reject( data );
		}
		return data;
	} );
};

// Write a section. The configuration travels in the URL, so zones are sent
// without the keys that still have the firmware default (the firmware fills
// them in again); this keeps the request short.
OSApp.IrrigationExt.save = function( endpoint, config, zoneDefaults ) {
	var compact = $.extend( {}, config );

	if ( Array.isArray( config.zones ) && zoneDefaults ) {
		compact.zones = config.zones.map( function( zone ) {
			var out = {},
				key;

			for ( key in zone ) {
				if ( Object.prototype.hasOwnProperty.call( zone, key ) && ( key === "sid" || zone[ key ] !== zoneDefaults[ key ] ) ) {
					out[ key ] = zone[ key ];
				}
			}
			return out;
		} );
	}
	return OSApp.IrrigationExt.request( endpoint, { json: JSON.stringify( compact ) } );
};

// Message for a failed request. The controller answers a rejected call with
// {"result":<code>} instead of the section object; anything else (no reply,
// plain text) is a connection problem.
OSApp.IrrigationExt.errorMessage = function( reply ) {
	var _ = OSApp.Language._,
		messages = {
			2: _( "Check device password and try again." ),
			16: _( "A required field is missing." ),
			17: _( "A value is out of range." ),
			18: _( "A field has an invalid format." ),
			48: _( "Operation not permitted." )
		};

	if ( reply && typeof reply === "object" && typeof reply.result === "number" && reply.result !== 1 ) {
		return ( messages[ reply.result ] || _( "Please check input and try again." ) ) + " (Error " + reply.result + ")";
	}
	return _( "Error connecting to device" );
};

OSApp.IrrigationExt.showFailure = function( reply ) {
	$.mobile.loading( "hide" );
	OSApp.Errors.showError( OSApp.IrrigationExt.errorMessage( reply ) );
};

// ============================================================================
// Feature detection and menu
// ============================================================================

OSApp.IrrigationExt.sessionKey = function() {
	var session = OSApp.currentSession,
		options = session && session.controller ? session.controller.options : null;

	if ( !options || typeof options.fwv === "undefined" ) {
		return null;
	}
	return [ session.token || session.ip, options.fwv, options.fwm ].join( "|" );
};

OSApp.IrrigationExt.isSupported = function() {
	var key = OSApp.IrrigationExt.sessionKey();
	return key !== null && key === OSApp.IrrigationExt._probeKey && OSApp.IrrigationExt._supported === true;
};

// Ask the controller once per connection whether it has the endpoints: a JSON
// object with "zones" from /wb means yes. Older firmware answers with a "page
// not found" text, the ESP8266 build has no such endpoint.
OSApp.IrrigationExt.probe = function( callback ) {
	var key = OSApp.IrrigationExt.sessionKey();

	callback = callback || function() {};

	if ( key === null ) {
		callback( false );
		return;
	}

	if ( key === OSApp.IrrigationExt._probeKey ) {
		if ( OSApp.IrrigationExt._supported !== null ) {
			callback( OSApp.IrrigationExt._supported );
		}
		return;
	}

	OSApp.IrrigationExt._probeKey = key;
	OSApp.IrrigationExt._supported = null;

	// The endpoints came with firmware 2.4.0; do not bother older controllers
	if ( !OSApp.Firmware.checkOSVersion( 240 ) ) {
		OSApp.IrrigationExt._supported = false;
		callback( false );
		return;
	}

	OSApp.IrrigationExt.request( "wb" ).then( function( data ) {
		return Array.isArray( data.zones );
	}, function() {
		return $.Deferred().resolve( false );
	} ).then( function( supported ) {
		if ( OSApp.IrrigationExt._probeKey !== key ) {
			return;
		}
		OSApp.IrrigationExt._supported = supported;
		callback( supported );
	} );
};

// Show or hide the side menu entries (called whenever the panel is updated)
OSApp.IrrigationExt.updateMenu = function( panel, listview ) {
	var items = panel.find( ".irrig-ext-menu" ),
		apply = function( supported ) {
			if ( supported ) {
				items.removeClass( "hidden" ).css( "display", "" );
			} else {
				items.addClass( "hidden" );
			}

			// Main functions that are not selected stay out of the menu
			OSApp.MainFunctions.applyMenu( panel );
			if ( listview && listview.length && listview.data( "mobile-listview" ) ) {
				listview.listview( "refresh" );
			}
		};

	apply( OSApp.IrrigationExt.isSupported() );
	OSApp.IrrigationExt.probe( apply );
};

// ============================================================================
// Page and popup scaffolding
// ============================================================================

OSApp.IrrigationExt.stopTimer = function() {
	if ( OSApp.IrrigationExt._timer ) {
		clearInterval( OSApp.IrrigationExt._timer );
		OSApp.IrrigationExt._timer = null;
	}
};

// Create a page, show it and return it. opt: { id, title, refresh, interval }
OSApp.IrrigationExt.openPage = function( opt ) {
	var page = $( "<div data-role='page' id='" + opt.id + "' class='irx-page'>" +
			"<div class='ui-content' role='main'><div class='irx-body'></div></div>" +
		"</div>" );

	OSApp.IrrigationExt.stopTimer();

	OSApp.UIDom.changeHeader( {
		title: opt.title,

		// As start page (e.g. the water balance as the only main function) there
		// is nothing to go back to: the button opens the menu, as on the other start pages
		leftBtn: OSApp.MainFunctions && OSApp.MainFunctions.startId() === opt.id ? {
			icon: "bullets",
			on: function() {
				OSApp.uiState.openPanel();
				return false;
			}
		} : {
			icon: "carat-l",
			text: OSApp.Language._( "Back" ),
			class: "ui-toolbar-back-btn",
			on: function() {
				OSApp.UIDom.goBack();
			}
		},
		rightBtn: {
			icon: "refresh",
			text: screen.width >= 500 ? OSApp.Language._( "Refresh" ) : "",
			on: function() {

				// Without it a refresh with unchanged values looks like a dead button;
				// every refresh function hides the loader again
				$.mobile.loading( "show" );
				opt.refresh( page, true );
			}
		}
	} );

	page.one( "pagehide", function() {
		OSApp.IrrigationExt.stopTimer();
		page.detach();
	} );

	$( "#" + opt.id ).remove();
	$.mobile.pageContainer.append( page );
	$.mobile.pageContainer.pagecontainer( "change", page );

	if ( opt.interval ) {
		OSApp.IrrigationExt._timer = setInterval( function() {
			if ( page.hasClass( "ui-page-active" ) && !$( ".ui-popup-active" ).length ) {
				opt.refresh( page, false );
			}
		}, opt.interval );
	}

	return page;
};

OSApp.IrrigationExt.setBody = function( page, html ) {
	page.find( ".irx-body" ).html( html ).enhanceWithin();
};

OSApp.IrrigationExt.notice = function( text, cls ) {
	return "<div class='irx-notice" + ( cls ? " " + cls : "" ) + "'>" + text + "</div>";
};

OSApp.IrrigationExt.kv = function( label, value ) {
	return "<div class='irx-kv'><span>" + label + "</span><b>" + value + "</b></div>";
};

OSApp.IrrigationExt.unsupportedNotice = function() {
	return OSApp.IrrigationExt.notice( OSApp.Language._( "This controller does not support this function. It needs firmware 2.4.0(231) or later on an ESP32 or OSPi controller." ), "irx-warn" );
};

// Options for a station picker; stations in "taken" (except "current") are left out
OSApp.IrrigationExt.stationOptions = function( current, taken ) {
	var names = OSApp.currentSession.controller.stations.snames,
		html = "",
		i;

	for ( i = 0; i < names.length; i++ ) {
		if ( i !== current && ( OSApp.Stations.isMaster( i ) || taken.indexOf( i ) !== -1 ) ) {
			continue;
		}
		html += "<option value='" + i + "'" + ( i === current ? " selected='selected'" : "" ) + ">" + OSApp.IrrigationExt.stationName( i ) + "</option>";
	}
	return html;
};

OSApp.IrrigationExt.sensorOptions = function( current ) {
	var sensors = OSApp.IrrigationExt.getSensors(),
		html = "<option value='0'>" + OSApp.Language._( "None" ) + "</option>",
		found = !current,
		i;

	for ( i = 0; i < sensors.length; i++ ) {
		if ( sensors[ i ].nr === current ) {
			found = true;
		}
		html += "<option value='" + sensors[ i ].nr + "'" + ( sensors[ i ].nr === current ? " selected='selected'" : "" ) + ">" +
			sensors[ i ].nr + " - " + OSApp.IrrigationExt.esc( sensors[ i ].name ) +
			( sensors[ i ].unit ? " (" + OSApp.IrrigationExt.esc( sensors[ i ].unit ) + ")" : "" ) + "</option>";
	}
	if ( !found ) {
		html += "<option value='" + current + "' selected='selected'>" + OSApp.Language._( "Sensor" ) + " " + current + "</option>";
	}
	return html;
};

// Build one form field. field: { key, label, type: "number"|"time"|"select", options, min, max, step, wide }
OSApp.IrrigationExt.fieldHtml = function( prefix, field, value ) {
	var id = prefix + "-" + field.key,
		html = "<div class='irx-field" + ( field.wide || field.type === "select" ? " irx-wide" : "" ) + "'>" +
			"<label for='" + id + "'>" + field.label + "</label>";

	if ( field.type === "select" ) {
		html += "<select data-mini='true' id='" + id + "'>" + field.options + "</select>";
	} else if ( field.type === "time" ) {
		html += "<input type='time' data-mini='true' id='" + id + "' value='" + OSApp.IrrigationExt.minToHHMM( value ) + "'>";
	} else {
		html += "<input type='number' data-mini='true' inputmode='decimal' step='" + ( field.step || "any" ) + "'" +
			( typeof field.min !== "undefined" ? " min='" + field.min + "'" : "" ) +
			( typeof field.max !== "undefined" ? " max='" + field.max + "'" : "" ) +
			" id='" + id + "' value='" + ( value === undefined || value === null ? "" : value ) + "'>";
	}
	return html + "</div>";
};

// Read the fields back; returns null (after showing a message) when a value is missing or out of range
OSApp.IrrigationExt.readFields = function( container, prefix, fields ) {
	var values = {},
		i, field, raw, value;

	for ( i = 0; i < fields.length; i++ ) {
		field = fields[ i ];
		raw = container.find( "#" + prefix + "-" + field.key ).val();

		if ( field.type === "select" ) {
			value = parseInt( raw, 10 );
			value = isNaN( value ) ? null : value;
		} else if ( field.type === "time" ) {
			value = OSApp.IrrigationExt.hhmmToMin( raw );
		} else {
			value = OSApp.IrrigationExt.parseNum( raw );
			if ( value !== null && field.step === 1 ) {
				value = Math.round( value );
			}
		}

		if ( value === null ||
			( typeof field.min !== "undefined" && value < field.min ) ||
			( typeof field.max !== "undefined" && value > field.max ) ) {
			OSApp.Errors.showError( OSApp.Language._( "Please check this value:" ) + " " + field.label );
			return null;
		}
		values[ field.key ] = value;
	}
	return values;
};

// Editor popup. opt: { title, fields, values, hint, validate( values ) -> message, save( values ) }
OSApp.IrrigationExt.showEditor = function( opt ) {
	var prefix = "irx-ed",
		html = "",
		i, popup;

	for ( i = 0; i < opt.fields.length; i++ ) {
		html += OSApp.IrrigationExt.fieldHtml( prefix, opt.fields[ i ], opt.values[ opt.fields[ i ].key ] );
	}

	$( "#irxEditor" ).popup( "destroy" ).remove();

	popup = $( "<div data-role='popup' data-theme='a' id='irxEditor' class='irx-editor'>" +
			"<div data-role='header' data-theme='b'><h1>" + opt.title + "</h1></div>" +
			"<div class='ui-content'>" +
				"<form>" +
					"<div class='irx-form'>" + html + "</div>" +
					( opt.hint ? "<p class='irx-hint'>" + opt.hint + "</p>" : "" ) +
					"<div class='irx-buttons'>" +
						"<a href='#' class='ui-btn ui-mini ui-corner-all ui-shadow irx-cancel'>" + OSApp.Language._( "Cancel" ) + "</a>" +
						"<a href='#' class='ui-btn ui-btn-b ui-mini ui-corner-all ui-shadow irx-save'>" + OSApp.Language._( "Save" ) + "</a>" +
					"</div>" +
				"</form>" +
			"</div>" +
		"</div>" );

	var submit = function() {
		var values = OSApp.IrrigationExt.readFields( popup, prefix, opt.fields ),
			message;

		if ( values === null ) {
			return false;
		}
		message = opt.validate ? opt.validate( values ) : "";
		if ( message ) {
			OSApp.Errors.showError( message );
			return false;
		}
		popup.popup( "close" );
		opt.save( values );
		return false;
	};

	popup.find( "form" ).on( "submit", submit );
	popup.find( ".irx-save" ).on( "click", submit );
	popup.find( ".irx-cancel" ).on( "click", function() {
		popup.popup( "close" );
		return false;
	} );

	OSApp.UIDom.openPopup( popup );
};

// ============================================================================
// Water balance (/wb)
// ============================================================================

OSApp.IrrigationExt.wbConfig = function( data ) {
	var config = OSApp.IrrigationExt.pick( data, OSApp.IrrigationExt.WB_KEYS ),
		zones = Array.isArray( data.zones ) ? data.zones : [],
		i;

	config.zones = [];
	for ( i = 0; i < zones.length; i++ ) {
		config.zones.push( OSApp.IrrigationExt.pick( zones[ i ], OSApp.IrrigationExt.WB_ZONE_KEYS, OSApp.IrrigationExt.WB_ZONE_DEFAULTS ) );
	}
	return config;
};

OSApp.IrrigationExt.wbZoneFields = function( zone, taken ) {
	return [
		{ key: "sid", type: "select", label: OSApp.Language._( "Station" ), options: OSApp.IrrigationExt.stationOptions( zone.sid, taken ) },
		{ key: "kc", label: OSApp.Language._( "Crop coefficient (Kc)" ), min: 0.05, max: 3 },
		{ key: "pr", label: OSApp.Language._( "Precipitation rate (mm/h)" ), min: 0, max: 1000 },
		{ key: "area", label: OSApp.Language._( "Irrigated area (m²)" ), min: 0 },
		{ key: "root", label: OSApp.Language._( "Root depth (mm)" ), min: 10, max: 5000 },
		{ key: "fc", label: OSApp.Language._( "Field capacity (% VWC)" ), min: 1, max: 100 },
		{ key: "wp", label: OSApp.Language._( "Wilting point (% VWC)" ), min: 0, max: 99 },
		{ key: "mad", label: OSApp.Language._( "Allowed depletion (% of TAW)" ), min: 1, max: 100 },
		{ key: "eff", label: OSApp.Language._( "Application efficiency (%)" ), min: 1, max: 100 },
		{ key: "max", label: OSApp.Language._( "Run time limit (% of program time, 0 = none)" ), min: 0, max: 1000, wide: true },
		{ key: "sn", type: "select", label: OSApp.Language._( "Soil moisture sensor (VWC in %)" ), options: OSApp.IrrigationExt.sensorOptions( zone.sn ) },
		{ key: "sw", label: OSApp.Language._( "Sensor weight (%)" ), min: 0, max: 100, wide: true }
	];
};

OSApp.IrrigationExt.wbEditZone = function( page, data, index ) {
	var config = OSApp.IrrigationExt.wbConfig( data ),
		isNew = index < 0,
		taken = [],
		zone, i;

	for ( i = 0; i < config.zones.length; i++ ) {
		if ( i !== index ) {
			taken.push( config.zones[ i ].sid );
		}
	}

	if ( isNew ) {
		zone = $.extend( {}, OSApp.IrrigationExt.WB_ZONE_DEFAULTS );
		zone.sid = -1;
		for ( i = 0; i < OSApp.currentSession.controller.stations.snames.length; i++ ) {
			if ( taken.indexOf( i ) === -1 && !OSApp.Stations.isMaster( i ) ) {
				zone.sid = i;
				break;
			}
		}
		if ( zone.sid < 0 ) {
			OSApp.Errors.showError( OSApp.Language._( "All stations are already in use." ) );
			return;
		}
	} else {
		zone = config.zones[ index ];
	}

	OSApp.IrrigationExt.showEditor( {
		title: isNew ? OSApp.Language._( "Add Zone" ) : OSApp.Language._( "Edit Zone" ),
		fields: OSApp.IrrigationExt.wbZoneFields( zone, taken ),
		values: zone,
		hint: OSApp.Language._( "Without a precipitation rate the zone is not adjusted. With an area and a flow sensor the irrigation depth is taken from the metered volume instead of the run time." ),
		validate: function( values ) {
			return values.wp >= values.fc ? OSApp.Language._( "The wilting point must be below the field capacity." ) : "";
		},
		save: function( values ) {
			if ( isNew ) {
				config.zones.push( values );
			} else {
				config.zones[ index ] = values;
			}
			OSApp.IrrigationExt.wbSave( page, config );
		}
	} );
};

OSApp.IrrigationExt.wbSave = function( page, config ) {
	$.mobile.loading( "show" );
	OSApp.IrrigationExt.save( "wb", config, OSApp.IrrigationExt.WB_ZONE_DEFAULTS ).then( function( data ) {
		$.mobile.loading( "hide" );
		OSApp.IrrigationExt.wbRender( page, data, true );
	}, OSApp.IrrigationExt.showFailure );
};

OSApp.IrrigationExt.wbSetDepletion = function( page, zone ) {
	OSApp.IrrigationExt.showEditor( {
		title: OSApp.Language._( "Set Depletion" ),
		fields: [ { key: "d", label: OSApp.Language._( "Depletion (mm)" ), min: 0, max: 10000, wide: true } ],
		values: { d: zone.d },
		hint: OSApp.Language._( "0 mm means the root zone is filled up to field capacity." ),
		save: function( values ) {
			$.mobile.loading( "show" );
			OSApp.IrrigationExt.request( "wb", { sid: zone.sid, d: values.d } ).then( function( data ) {
				$.mobile.loading( "hide" );
				OSApp.IrrigationExt.wbRender( page, data, false );
			}, OSApp.IrrigationExt.showFailure );
		}
	} );
};

OSApp.IrrigationExt.wbFeed = function( page, data ) {
	var st = data.st || {};

	OSApp.IrrigationExt.showEditor( {
		title: OSApp.Language._( "Enter ET0 and Rain" ),
		fields: [
			{ key: "et0", label: OSApp.Language._( "ET0 today (mm)" ), min: 0, max: 50 },
			{ key: "rain", label: OSApp.Language._( "Rain today (mm)" ), min: 0, max: 1000 }
		],
		values: { et0: st.cet0 > 0 ? st.cet0 : 0, rain: st.crain > 0 ? st.crain : 0 },
		hint: OSApp.Language._( "The values apply to today only and override the sensors." ),
		save: function( values ) {
			$.mobile.loading( "show" );
			OSApp.IrrigationExt.request( "wb", values ).then( function( reply ) {
				$.mobile.loading( "hide" );
				OSApp.IrrigationExt.wbRender( page, reply, false );
			}, OSApp.IrrigationExt.showFailure );
		}
	} );
};

OSApp.IrrigationExt.wbStateHtml = function( data ) {
	var _ = OSApp.Language._,
		num = OSApp.IrrigationExt.num,
		st = data.st || {},
		zones = Array.isArray( data.zones ) ? data.zones : [],
		sources = [ _( "none" ), _( "sensor" ), _( "temperature (Hargreaves)" ), _( "entered by hand" ), _( "default value" ) ],
		html = "",
		i, zone, taw, fill, mark, state, due;

	if ( !data.en ) {
		html += OSApp.IrrigationExt.notice( _( "The water balance is switched off. Programs run with their normal weather adjustment." ) );
	}

	html += "<div class='irx-card'>" +
		"<div class='irx-card-head'><span class='irx-card-title'>" + _( "Weather Data" ) + "</span></div>" +
		OSApp.IrrigationExt.kv( _( "ET0 collected today" ), st.cet0 >= 0 ? num( st.cet0 ) + " mm" : "--" ) +
		OSApp.IrrigationExt.kv( _( "Rain collected today" ), st.crain >= 0 ? num( st.crain ) + " mm" : "--" ) +
		OSApp.IrrigationExt.kv( _( "Last daily step" ), "ET0 " + num( st.et0 ) + " mm, " + _( "Rain" ) + " " + num( st.rain ) + " mm" ) +
		OSApp.IrrigationExt.kv( _( "ET0 source" ), sources[ st.src ] || "--" ) +
		"<div class='irx-buttons'><a href='#' class='ui-btn ui-mini ui-corner-all ui-shadow irx-wb-feed'>" + _( "Enter ET0 and Rain" ) + "</a></div>" +
		"</div>";

	for ( i = 0; i < zones.length; i++ ) {
		zone = zones[ i ];
		taw = Number( zone.taw ) || 0;
		fill = taw > 0 ? Math.max( 0, Math.min( 100, zone.d / taw * 100 ) ) : 0;
		mark = taw > 0 ? Math.max( 0, Math.min( 100, zone.raw / taw * 100 ) ) : 0;
		due = zone.d >= zone.raw;
		state = zone.d >= taw && taw > 0 ? "irx-bad" : ( due ? "irx-due" : "irx-ok" );

		html += "<div class='irx-card irx-zone' data-index='" + i + "'>" +
			"<div class='irx-card-head'>" +
				"<span class='irx-card-name'>" + OSApp.IrrigationExt.stationImageHtml( zone.sid ) +
					"<span class='irx-card-title'>" + OSApp.IrrigationExt.stationName( zone.sid ) + "</span>" +
					OSApp.IrrigationExt.zoneSettingsButton( zone.sid ) + "</span>" +
				"<span class='irx-badge " + state + "'>" + ( due ? _( "Irrigation due" ) : _( "Enough water" ) ) + "</span>" +
			"</div>" +
			"<div class='irx-bar " + state + "'>" +
				"<div class='irx-bar-fill' style='width:" + fill.toFixed( 1 ) + "%'></div>" +
				"<div class='irx-bar-mark' style='left:" + mark.toFixed( 1 ) + "%'></div>" +
			"</div>" +
			"<div class='irx-bar-legend'>" +
				"<span>" + _( "Depletion" ) + " " + num( zone.d, 1 ) + " mm</span>" +
				"<span>" + _( "Threshold" ) + " " + num( zone.raw, 1 ) + " mm</span>" +
				"<span>TAW " + num( zone.taw, 1 ) + " mm</span>" +
			"</div>" +
			OSApp.IrrigationExt.kv( _( "Modelled depletion" ), num( zone.dm, 1 ) + " mm" ) +
			OSApp.IrrigationExt.kv( _( "Soil moisture sensor" ), zone.sn ?
				OSApp.IrrigationExt.sensorName( zone.sn ) + " (" + ( zone.sok ? _( "in use" ) : _( "no valid reading" ) ) + ")" : _( "None" ) ) +
			OSApp.IrrigationExt.kv( _( "Run time to refill now" ), OSApp.IrrigationExt.formatDuration( zone.rt ) ) +
			OSApp.IrrigationExt.kv( _( "Last irrigation" ), zone.lt ? num( zone.lmm, 1 ) + " mm, " + OSApp.IrrigationExt.formatDeviceTime( zone.lt ) : "--" ) +
			OSApp.IrrigationExt.kv( _( "Zone data" ), "Kc " + num( zone.kc ) + ", " + num( zone.pr, 1 ) + " mm/h" +
				( zone.area ? ", " + num( zone.area, 1 ) + " m²" : "" ) ) +
			( !zone.pr ? OSApp.IrrigationExt.notice( _( "No precipitation rate set: this zone is not adjusted." ), "irx-warn" ) : "" ) +
			"<div class='irx-buttons'>" +
				"<a href='#' class='ui-btn ui-mini ui-corner-all ui-shadow irx-wb-edit'>" + _( "Edit" ) + "</a>" +
				"<a href='#' class='ui-btn ui-mini ui-corner-all ui-shadow irx-wb-setd'>" + _( "Set Depletion" ) + "</a>" +
				"<a href='#' class='ui-btn ui-mini ui-corner-all ui-shadow red irx-wb-del'>" + _( "Delete" ) + "</a>" +
			"</div>" +
			"</div>";
	}

	if ( !zones.length ) {
		html += OSApp.IrrigationExt.notice( _( "No zones yet. Add the stations the water balance should manage." ) );
	}

	html += "<a href='#' class='ui-btn ui-btn-b ui-corner-all ui-shadow ui-btn-icon-left ui-icon-plus irx-wb-add'>" + _( "Add Zone" ) + "</a>";
	return html;
};

OSApp.IrrigationExt.wbGlobalFields = function( data ) {
	var _ = OSApp.Language._;

	data = data || {};
	return [
		{ key: "et0", type: "select", label: _( "ET0 sensor (mm/day)" ), options: OSApp.IrrigationExt.sensorOptions( data.et0 ) },
		{ key: "rain", type: "select", label: _( "Rain sensor (mm per day)" ), options: OSApp.IrrigationExt.sensorOptions( data.rain ) },
		{ key: "temp", type: "select", label: _( "Air temperature sensor (fallback)" ), options: OSApp.IrrigationExt.sensorOptions( data.temp ) },
		{ key: "et0d", label: _( "Default ET0 (mm/day)" ), min: 0, max: 50 },
		{ key: "reff", label: _( "Effective rain (%)" ), min: 0, max: 100 }
	];
};

OSApp.IrrigationExt.wbSettingsHtml = function( data ) {
	var _ = OSApp.Language._,
		fields = OSApp.IrrigationExt.wbGlobalFields( data ),
		form = "",
		i;

	for ( i = 0; i < fields.length; i++ ) {
		form += OSApp.IrrigationExt.fieldHtml( "irx-wb", fields[ i ], data[ fields[ i ].key ] );
	}

	return "<div class='irx-card'>" +
		"<div class='irx-card-head'><span class='irx-card-title'>" + _( "Settings" ) + "</span></div>" +
		"<label for='irx-wb-en'><input type='checkbox' data-mini='true' id='irx-wb-en'" + ( data.en ? " checked='checked'" : "" ) + ">" + _( "Enable water balance" ) + "</label>" +
		"<div class='irx-form'>" + form + "</div>" +
		"<p class='irx-hint'>" + _( "Zones are only adjusted in programs with weather adjustment enabled. Manual and run-once runs are not changed." ) + "</p>" +
		"<div class='irx-buttons'><a href='#' class='ui-btn ui-btn-b ui-mini ui-corner-all ui-shadow irx-wb-save'>" + _( "Save" ) + "</a></div>" +
		"</div>";
};

OSApp.IrrigationExt.wbRender = function( page, data, withSettings ) {
	var body = page.find( ".irx-body" );

	page.data( "irx", data );

	if ( withSettings || !body.find( ".irx-state" ).length ) {
		body.html( "<div class='irx-state'></div><div class='irx-settings'></div>" );
		body.find( ".irx-settings" ).html( OSApp.IrrigationExt.wbSettingsHtml( data ) );
	}
	body.find( ".irx-state" ).html( OSApp.IrrigationExt.wbStateHtml( data ) );
	body.enhanceWithin();
};

OSApp.IrrigationExt.wbRefresh = function( page, withSettings ) {
	OSApp.IrrigationExt.request( "wb" ).then( function( data ) {
		$.mobile.loading( "hide" );
		OSApp.IrrigationExt.wbRender( page, data, withSettings );
	}, function() {
		$.mobile.loading( "hide" );
		if ( withSettings ) {
			OSApp.IrrigationExt.setBody( page, OSApp.IrrigationExt.unsupportedNotice() );
		}
	} );
};

OSApp.IrrigationExt.displayWaterBalance = function() {
	var _ = OSApp.Language._,
		page = OSApp.IrrigationExt.openPage( {
			id: "waterbalance",
			title: _( "Water Balance" ),
			refresh: OSApp.IrrigationExt.wbRefresh,
			interval: 30000
		} );

	page.on( "click", ".irx-wb-add", function() {
		OSApp.IrrigationExt.wbEditZone( page, page.data( "irx" ), -1 );
		return false;
	} );

	page.on( "click", ".irx-zone-settings", function() {
		OSApp.IrrigationExt.editZoneStation( parseInt( $( this ).data( "sid" ), 10 ), function() {
			OSApp.IrrigationExt.wbRefresh( page, false );
		} );
		return false;
	} );

	page.on( "click", ".irx-wb-edit", function() {
		OSApp.IrrigationExt.wbEditZone( page, page.data( "irx" ), parseInt( $( this ).closest( ".irx-zone" ).data( "index" ), 10 ) );
		return false;
	} );

	page.on( "click", ".irx-wb-setd", function() {
		var data = page.data( "irx" );
		OSApp.IrrigationExt.wbSetDepletion( page, data.zones[ parseInt( $( this ).closest( ".irx-zone" ).data( "index" ), 10 ) ] );
		return false;
	} );

	page.on( "click", ".irx-wb-del", function() {
		var config = OSApp.IrrigationExt.wbConfig( page.data( "irx" ) ),
			index = parseInt( $( this ).closest( ".irx-zone" ).data( "index" ), 10 );

		OSApp.UIDom.areYouSure( _( "Are you sure you want to delete this zone?" ), OSApp.IrrigationExt.stationName( config.zones[ index ].sid ), function() {
			config.zones.splice( index, 1 );
			OSApp.IrrigationExt.wbSave( page, config );
		} );
		return false;
	} );

	page.on( "click", ".irx-wb-feed", function() {
		OSApp.IrrigationExt.wbFeed( page, page.data( "irx" ) );
		return false;
	} );

	page.on( "click", ".irx-wb-save", function() {
		var config = OSApp.IrrigationExt.wbConfig( page.data( "irx" ) ),
			values = OSApp.IrrigationExt.readFields( page, "irx-wb", OSApp.IrrigationExt.wbGlobalFields() );

		if ( values === null ) {
			return false;
		}
		$.extend( config, values, { en: page.find( "#irx-wb-en" ).is( ":checked" ) ? 1 : 0 } );
		OSApp.IrrigationExt.wbSave( page, config );
		return false;
	} );

	$.mobile.loading( "show" );
	OSApp.IrrigationExt.loadSensors().then( function() {
		OSApp.IrrigationExt.wbRefresh( page, true );
	} );
};

// ============================================================================
// Leak detection (/lk)
// ============================================================================

OSApp.IrrigationExt.LK_FIELDS = function() {
	var _ = OSApp.Language._;
	return [
		{ key: "ithr", label: _( "Idle threshold (L/min, 0 = off)" ), min: 0, max: 100000, wide: true },
		{ key: "idly", label: _( "Wait after last valve (s)" ), min: 0, max: 86400, step: 1 },
		{ key: "iwin", label: _( "Measuring window (s)" ), min: 10, max: 86400, step: 1 },
		{ key: "hi", label: _( "Allowed excess (%, 0 = off)" ), min: 0, max: 1000, step: 1 },
		{ key: "lo", label: _( "Allowed shortfall (%, 0 = off)" ), min: 0, max: 100, step: 1 },
		{ key: "ddly", label: _( "Ignore after valve change (s)" ), min: 0, max: 86400, step: 1 },
		{ key: "hold", label: _( "Deviation must persist (s)" ), min: 0, max: 86400, step: 1 }
	];
};

OSApp.IrrigationExt.lkStateHtml = function( data ) {
	var _ = OSApp.Language._,
		num = OSApp.IrrigationExt.num,
		st = data.st || {},
		reasons = [ "", _( "Water is flowing although all valves are closed." ), _( "The flow is higher than the learned value." ), _( "The flow is lower than the learned value." ) ],
		html = "";

	if ( st.alarm || st.lock ) {
		html += "<div class='irx-alarm'>" +
			"<div class='irx-alarm-title'>" + _( "Leak alarm" ) + "</div>" +
			( reasons[ st.alarm ] ? "<div>" + reasons[ st.alarm ] + "</div>" : "" ) +
			"<div class='irx-alarm-detail'>" +
				( st.sid >= 0 ? _( "Station" ) + ": " + OSApp.IrrigationExt.stationName( st.sid ) + "<br>" : "" ) +
				( st.t ? _( "Time" ) + ": " + OSApp.IrrigationExt.formatDeviceTime( st.t ) + "<br>" : "" ) +
				_( "Flow" ) + ": " + num( st.rate ) + " L/min" +
			"</div>" +
			( st.lock ? "<div class='irx-alarm-lock'>" + _( "Lockout active: no program starts until the alarm is acknowledged." ) + "</div>" : "" ) +
			"<a href='#' class='ui-btn ui-corner-all ui-shadow irx-lk-ack'>" + _( "Acknowledge" ) + "</a>" +
			"</div>";
	}

	if ( !st.flow ) {
		html += OSApp.IrrigationExt.notice( _( "No flow sensor is configured. Leak detection needs a flow sensor on sensor input 1." ), "irx-warn" );
	}

	if ( !data.en ) {
		html += OSApp.IrrigationExt.notice( _( "Leak detection is switched off." ) );
	}

	html += "<div class='irx-card'>" +
		"<div class='irx-card-head'><span class='irx-card-title'>" + _( "Current State" ) + "</span>" +
			"<span class='irx-badge " + ( st.alarm ? "irx-bad" : "irx-ok" ) + "'>" + ( st.alarm ? _( "Alarm" ) : _( "No alarm" ) ) + "</span></div>" +
		OSApp.IrrigationExt.kv( _( "Flow in the last idle window" ), num( st.idle ) + " L/min" ) +
		OSApp.IrrigationExt.kv( _( "Expected flow now" ), num( st.exp ) + " L/min" ) +
		OSApp.IrrigationExt.kv( _( "Measured flow now" ), num( st.cur ) + " L/min" ) +
		OSApp.IrrigationExt.kv( _( "Lockout" ), st.lock ? _( "Active" ) : _( "Off" ) ) +
		"</div>";

	return html;
};

OSApp.IrrigationExt.lkSettingsHtml = function( data ) {
	var _ = OSApp.Language._,
		fields = OSApp.IrrigationExt.LK_FIELDS(),
		act = parseInt( data.act, 10 ) || 0,
		idle = "",
		run = "",
		i;

	for ( i = 0; i < fields.length; i++ ) {
		if ( i < 3 ) {
			idle += OSApp.IrrigationExt.fieldHtml( "irx-lk", fields[ i ], data[ fields[ i ].key ] );
		} else {
			run += OSApp.IrrigationExt.fieldHtml( "irx-lk", fields[ i ], data[ fields[ i ].key ] );
		}
	}

	return "<div class='irx-card'>" +
		"<div class='irx-card-head'><span class='irx-card-title'>" + _( "Settings" ) + "</span></div>" +
		"<label for='irx-lk-en'><input type='checkbox' data-mini='true' id='irx-lk-en'" + ( data.en ? " checked='checked'" : "" ) + ">" + _( "Enable leak detection" ) + "</label>" +
		"<div class='irx-subtitle'>" + _( "All valves closed" ) + "</div>" +
		"<div class='irx-form'>" + idle + "</div>" +
		"<div class='irx-subtitle'>" + _( "While watering" ) + "</div>" +
		"<div class='irx-form'>" + run + "</div>" +
		"<div class='irx-subtitle'>" + _( "Action on alarm" ) + "</div>" +
		"<label for='irx-lk-act1'><input type='checkbox' data-mini='true' id='irx-lk-act1'" + ( act & 1 ? " checked='checked'" : "" ) + ">" + _( "Close the running zones on a flow deviation" ) + "</label>" +
		"<label for='irx-lk-act2'><input type='checkbox' data-mini='true' id='irx-lk-act2'" + ( act & 2 ? " checked='checked'" : "" ) + ">" + _( "Stop all stations (master valves close as well)" ) + "</label>" +
		"<label for='irx-lk-act4'><input type='checkbox' data-mini='true' id='irx-lk-act4'" + ( act & 4 ? " checked='checked'" : "" ) + ">" + _( "Lockout: no program starts until the alarm is acknowledged" ) + "</label>" +
		"<p class='irx-hint'>" + _( "While watering, the flow is compared with the learned flow of the running stations. Notifications use the existing events for pipe burst and flow alert." ) + "</p>" +
		"<div class='irx-buttons'><a href='#' class='ui-btn ui-btn-b ui-mini ui-corner-all ui-shadow irx-lk-save'>" + _( "Save" ) + "</a></div>" +
		"</div>";
};

OSApp.IrrigationExt.lkRender = function( page, data, withSettings ) {
	var body = page.find( ".irx-body" );

	page.data( "irx", data );

	if ( withSettings || !body.find( ".irx-state" ).length ) {
		body.html( "<div class='irx-state'></div><div class='irx-settings'></div>" );
		body.find( ".irx-settings" ).html( OSApp.IrrigationExt.lkSettingsHtml( data ) );
	}
	body.find( ".irx-state" ).html( OSApp.IrrigationExt.lkStateHtml( data ) );
	body.enhanceWithin();
};

OSApp.IrrigationExt.lkRefresh = function( page, withSettings ) {
	OSApp.IrrigationExt.request( "lk" ).then( function( data ) {
		$.mobile.loading( "hide" );
		OSApp.IrrigationExt.lkRender( page, data, withSettings );
	}, function() {
		$.mobile.loading( "hide" );
		if ( withSettings ) {
			OSApp.IrrigationExt.setBody( page, OSApp.IrrigationExt.unsupportedNotice() );
		}
	} );
};

OSApp.IrrigationExt.displayLeakDetection = function() {
	var _ = OSApp.Language._,
		page = OSApp.IrrigationExt.openPage( {
			id: "leakdetection",
			title: _( "Leak Detection" ),
			refresh: OSApp.IrrigationExt.lkRefresh,
			interval: 15000
		} );

	page.on( "click", ".irx-lk-ack", function() {
		$.mobile.loading( "show" );
		OSApp.IrrigationExt.request( "lk", { clr: 1 } ).then( function( data ) {
			$.mobile.loading( "hide" );
			OSApp.IrrigationExt.lkRender( page, data, false );
		}, OSApp.IrrigationExt.showFailure );
		return false;
	} );

	page.on( "click", ".irx-lk-save", function() {
		var values = OSApp.IrrigationExt.readFields( page, "irx-lk", OSApp.IrrigationExt.LK_FIELDS() );

		if ( values === null ) {
			return false;
		}
		values.en = page.find( "#irx-lk-en" ).is( ":checked" ) ? 1 : 0;
		values.act = ( page.find( "#irx-lk-act1" ).is( ":checked" ) ? 1 : 0 ) |
			( page.find( "#irx-lk-act2" ).is( ":checked" ) ? 2 : 0 ) |
			( page.find( "#irx-lk-act4" ).is( ":checked" ) ? 4 : 0 );

		$.mobile.loading( "show" );
		OSApp.IrrigationExt.save( "lk", OSApp.IrrigationExt.pick( values, OSApp.IrrigationExt.LK_KEYS ) ).then( function( data ) {
			$.mobile.loading( "hide" );
			OSApp.IrrigationExt.lkRender( page, data, true );
		}, OSApp.IrrigationExt.showFailure );
		return false;
	} );

	$.mobile.loading( "show" );
	OSApp.IrrigationExt.lkRefresh( page, true );
};

// ============================================================================
// Crop steering (/cg)
// ============================================================================

OSApp.IrrigationExt.cgConfig = function( data ) {
	var config = { en: data.en ? 1 : 0, zones: [] },
		zones = Array.isArray( data.zones ) ? data.zones : [],
		i;

	for ( i = 0; i < zones.length; i++ ) {
		config.zones.push( OSApp.IrrigationExt.pick( zones[ i ], OSApp.IrrigationExt.CG_ZONE_KEYS, OSApp.IrrigationExt.CG_ZONE_DEFAULTS ) );
	}
	return config;
};

// Does the controller know strategy, dryback band and fill-up (see crop-steering-main.js)?
OSApp.IrrigationExt.cgExtended = function( data ) {
	return OSApp.CropSteeringMain.isSupported() || OSApp.CropSteeringMain.replySupports( data ) === true;
};

OSApp.IrrigationExt.cgStrategyNames = function() {
	var _ = OSApp.Language._;
	return [ _( "None" ), _( "Vegetative" ), _( "Generative" ) ];
};

OSApp.IrrigationExt.cgZoneFields = function( zone, taken, extended ) {
	var _ = OSApp.Language._,
		fields = OSApp.IrrigationExt.cgBaseFields( zone, taken ),
		names = OSApp.IrrigationExt.cgStrategyNames(),
		options = "",
		i;

	if ( !extended ) {
		return fields;
	}

	for ( i = 0; i < names.length; i++ ) {
		options += "<option value='" + i + "'" + ( i === ( parseInt( zone.str, 10 ) || 0 ) ? " selected='selected'" : "" ) + ">" + names[ i ] + "</option>";
	}

	return fields.concat( [
		{ key: "str", type: "select", label: _( "Strategy" ), options: options },
		{ key: "dbl", label: _( "Dryback overnight from (%)" ), min: 0, max: 100 },
		{ key: "dbh", label: _( "Dryback overnight to (%)" ), min: 0, max: 100 },
		{ key: "fmax", label: _( "Max. shots of a fill-up run" ), min: 1, max: 30, step: 1, wide: true }
	] );
};

OSApp.IrrigationExt.cgBaseFields = function( zone, taken ) {
	var _ = OSApp.Language._;
	return [
		{ key: "sid", type: "select", label: _( "Station" ), options: OSApp.IrrigationExt.stationOptions( zone.sid, taken ) },
		{ key: "sn", type: "select", label: _( "VWC sensor (%)" ), options: OSApp.IrrigationExt.sensorOptions( zone.sn ) },
		{ key: "p1", type: "time", label: _( "P1 start (saturation)" ) },
		{ key: "p2", type: "time", label: _( "P2 start at the latest" ) },
		{ key: "p3", type: "time", label: _( "End of the window" ) },
		{ key: "max", label: _( "Max. shots per day (0 = no limit)" ), min: 0, max: 1000, step: 1 },
		{ key: "vt", label: _( "Target VWC (%)" ), min: 0, max: 100 },
		{ key: "vm", label: _( "Maintenance threshold (%)" ), min: 0, max: 100 },
		{ key: "shot", label: _( "Shot size (s)" ), min: 1, max: 3600, step: 1 },
		{ key: "gap", label: _( "Pause after a shot (s)" ), min: 0, max: 86400, step: 1 },
		{ key: "ec", type: "select", label: _( "EC sensor" ), options: OSApp.IrrigationExt.sensorOptions( zone.ec ) },
		{ key: "ecm", label: _( "EC limit (0 = not used)" ), min: 0, max: 100000 },
		{ key: "ecb", label: _( "Larger shot at high EC (%)" ), min: 0, max: 1000, step: 1 },
		{ key: "stale", label: _( "Reading is valid for (s)" ), min: 30, max: 86400, step: 1, wide: true }
	];
};

OSApp.IrrigationExt.cgEditZone = function( page, data, index ) {
	var _ = OSApp.Language._,
		config = OSApp.IrrigationExt.cgConfig( data ),
		extended = OSApp.IrrigationExt.cgExtended( data ),
		isNew = index < 0,
		taken = [],
		zone, band, i;

	for ( i = 0; i < config.zones.length; i++ ) {
		if ( i !== index ) {
			taken.push( config.zones[ i ].sid );
		}
	}

	if ( isNew ) {
		zone = $.extend( {}, OSApp.IrrigationExt.CG_ZONE_DEFAULTS );
		zone.sid = -1;
		for ( i = 0; i < OSApp.currentSession.controller.stations.snames.length; i++ ) {
			if ( taken.indexOf( i ) === -1 && !OSApp.Stations.isMaster( i ) ) {
				zone.sid = i;
				break;
			}
		}
		if ( zone.sid < 0 ) {
			OSApp.Errors.showError( _( "All stations are already in use." ) );
			return;
		}
	} else {
		zone = config.zones[ index ];
	}

	// The editor needs a band to show: the one of the strategy, vegetative without one
	if ( extended && ( typeof zone.dbl !== "number" || typeof zone.dbh !== "number" ) ) {
		band = OSApp.CropSteeringMain.defaultBand( zone.str ) || OSApp.CropSteeringMain.defaultBand( 1 );
		zone = $.extend( {}, zone, { dbl: band[ 0 ], dbh: band[ 1 ] } );
	}

	OSApp.IrrigationExt.showEditor( {
		title: isNew ? _( "Add Zone" ) : _( "Edit Zone" ),
		fields: OSApp.IrrigationExt.cgZoneFields( zone, taken, extended ),
		values: zone,
		hint: _( "Do not put a steered station into a program as well. Without a valid VWC reading no shot is given." ),
		validate: function( values ) {
			if ( !values.sn ) {
				return _( "Please select a VWC sensor." );
			}
			if ( !( values.p1 < values.p2 && values.p2 < values.p3 ) ) {
				return _( "The times must be in ascending order and must not cross midnight." );
			}
			if ( values.vm > values.vt ) {
				return _( "The maintenance threshold must not be above the target VWC." );
			}
			if ( extended && values.dbl >= values.dbh ) {
				return _( "The dryback band must run from a lower to a higher value." );
			}
			return "";
		},
		save: function( values ) {
			if ( isNew ) {
				config.zones.push( values );
			} else {
				config.zones[ index ] = values;
			}
			OSApp.IrrigationExt.cgSave( page, config );
		}
	} );

	// A new SMT100 is brought into use by the assistant; it comes back to this table
	$( "#irxEditor" ).find( "#irx-ed-sn" ).closest( ".irx-field" ).append(
		"<a href='#' class='irx-wizard-link'>" + _( "Set up a new sensor with the assistant" ) + "</a>" );
	$( "#irxEditor" ).on( "click", ".irx-wizard-link", function() {
		var popup = $( "#irxEditor" ),
			sid = parseInt( popup.find( "#irx-ed-sid" ).val(), 10 );

		popup.one( "popupafterclose", function() {
			OSApp.SensorWizard.open( isNaN( sid ) ? {} : { sid: sid } );
		} );
		popup.popup( "close" );
		return false;
	} );

	// Picking another strategy moves the band along, unless it was tuned by hand
	if ( extended ) {
		$( "#irxEditor" ).data( "str", parseInt( zone.str, 10 ) || 0 ).on( "change", "#irx-ed-str", function() {
			var popup = $( "#irxEditor" ),
				next = parseInt( $( this ).val(), 10 ) || 0,
				current = {
					str: popup.data( "str" ),
					dbl: OSApp.IrrigationExt.parseNum( popup.find( "#irx-ed-dbl" ).val() ),
					dbh: OSApp.IrrigationExt.parseNum( popup.find( "#irx-ed-dbh" ).val() )
				},
				changed = OSApp.CropSteeringMain.withStrategy( current, next );

			popup.data( "str", next );
			popup.find( "#irx-ed-dbl" ).val( changed.dbl );
			popup.find( "#irx-ed-dbh" ).val( changed.dbh );
		} );
	}
};

OSApp.IrrigationExt.cgSave = function( page, config ) {
	$.mobile.loading( "show" );
	OSApp.IrrigationExt.save( "cg", config, OSApp.IrrigationExt.CG_ZONE_DEFAULTS ).then( function( data ) {
		$.mobile.loading( "hide" );
		OSApp.IrrigationExt.cgRender( page, data, true );
	}, OSApp.IrrigationExt.showFailure );
};

OSApp.IrrigationExt.cgStateHtml = function( data ) {
	var _ = OSApp.Language._,
		num = OSApp.IrrigationExt.num,
		minToHHMM = OSApp.IrrigationExt.minToHHMM,
		zones = Array.isArray( data.zones ) ? data.zones : [],
		phases = [ _( "Dryback" ), _( "P1 Saturation" ), _( "P2 Maintenance" ) ],
		strategies = OSApp.IrrigationExt.cgStrategyNames(),
		html = "",
		i, zone, valid;

	// Switched on and off only under main functions (#mainfunctions)
	if ( !data.en ) {
		html += OSApp.IrrigationExt.notice( _( "Crop steering is switched off. No shots are given. Switch it on under main functions." ) +
			" <a href='#' class='irx-cg-functions'>" + _( "Set up main functions" ) + "</a>" );
	}

	for ( i = 0; i < zones.length; i++ ) {
		zone = zones[ i ];
		valid = typeof zone.ok === "undefined" ? true : !!zone.ok;

		html += "<div class='irx-card irx-zone' data-index='" + i + "'>" +
			"<div class='irx-card-head'>" +
				"<span class='irx-card-name'>" + OSApp.IrrigationExt.stationImageHtml( zone.sid ) +
					"<span class='irx-card-title'>" + OSApp.IrrigationExt.stationName( zone.sid ) + "</span>" +
					OSApp.IrrigationExt.zoneSettingsButton( zone.sid ) + "</span>" +
				"<span class='irx-badge irx-phase" + ( parseInt( zone.ph, 10 ) || 0 ) + "'>" + ( phases[ zone.ph ] || phases[ 0 ] ) + "</span>" +
			"</div>" +
			"<div class='irx-phases'>" +
				"<span><i>P1</i>" + minToHHMM( zone.p1 ) + "</span>" +
				"<span><i>P2</i>" + minToHHMM( zone.p2 ) + "</span>" +
				"<span><i>" + _( "End" ) + "</i>" + minToHHMM( zone.p3 ) + "</span>" +
			"</div>" +
			OSApp.IrrigationExt.kv( _( "VWC sensor" ), OSApp.IrrigationExt.sensorName( zone.sn ) ) +
			OSApp.IrrigationExt.kv( _( "VWC now" ), valid ? num( zone.vwc, 1 ) + " %" : _( "no valid reading" ) ) +
			OSApp.IrrigationExt.kv( _( "Target / maintenance" ), num( zone.vt, 1 ) + " % / " + num( zone.vm, 1 ) + " %" ) +
			( typeof zone.str !== "undefined" ? OSApp.IrrigationExt.kv( _( "Strategy" ), ( strategies[ zone.str ] || strategies[ 0 ] ) +
				( zone.dbh > zone.dbl ? " · " + _( "Dryback overnight" ) + " " + num( zone.dbl, 1 ) + "–" + num( zone.dbh, 1 ) + " %" : "" ) ) : "" ) +
			OSApp.IrrigationExt.kv( _( "Peak today" ), num( zone.peak, 1 ) + " %" ) +
			OSApp.IrrigationExt.kv( _( "Dryback so far" ), num( zone.db, 1 ) + " %" ) +
			OSApp.IrrigationExt.kv( _( "Shots today" ), ( parseInt( zone.n, 10 ) || 0 ) + ( zone.max ? " / " + zone.max : "" ) +
				" (" + zone.shot + " s)" ) +
			OSApp.IrrigationExt.kv( _( "Next shot not before" ), zone.next ? OSApp.IrrigationExt.formatDeviceTime( zone.next ) : "--" ) +
			"<div class='irx-buttons'>" +
				"<a href='#' class='ui-btn ui-mini ui-corner-all ui-shadow irx-cg-edit'>" + _( "Edit" ) + "</a>" +
				"<a href='#' class='ui-btn ui-mini ui-corner-all ui-shadow red irx-cg-del'>" + _( "Delete" ) + "</a>" +
			"</div>" +
			"</div>";
	}

	if ( !zones.length ) {
		html += OSApp.IrrigationExt.notice( _( "No zones yet. Add a station with a substrate moisture sensor." ) );
	}

	html += "<a href='#' class='ui-btn ui-btn-b ui-corner-all ui-shadow ui-btn-icon-left ui-icon-plus irx-cg-add'>" + _( "Add Zone" ) + "</a>" +
		"<a href='#' class='ui-btn ui-corner-all ui-shadow ui-btn-icon-left ui-icon-star irx-cg-wizard'>" + _( "Sensor assistant: set up a new SMT100" ) + "</a>" +
		"<a href='#' class='irx-wizard-link irx-cg-functions'>" + _( "Set up main functions" ) + "</a>";
	return html;
};

// Gear button that opens the station dialog (name and zone parameters) of a station
OSApp.IrrigationExt.zoneSettingsButton = function( sid ) {
	var label = OSApp.Language._( "Zone settings" );

	return "<a href='#' class='irx-zone-settings' data-sid='" + sid + "' role='button' aria-label='" + label + "' title='" + label + "'>" +
		"<svg width='20' height='20' viewBox='0 0 24 24' aria-hidden='true'><circle cx='12' cy='12' r='3'/>" +
		"<path d='M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z'/></svg></a>";
};

// Opens the station dialog of the station list for a crop steering or water
// balance zone and redraws the page once the controller has the new names
OSApp.IrrigationExt.editZoneStation = function( sid, redraw ) {
	$( "html" ).off( "datarefresh.irxzone" ).one( "datarefresh.irxzone", redraw );
	OSApp.Dashboard.editStation( sid, function( found ) {
		if ( found ) {
			OSApp.IrrigationExt.loadStationImages().then( redraw );
			return;
		}
		if ( !found ) {
			$( "html" ).off( "datarefresh.irxzone" );
			OSApp.Errors.showError( OSApp.Language._( "The zone settings could not be opened. Open them from the station list." ) );
		}
	} );
};

OSApp.IrrigationExt.cgSettingsHtml = function() {
	var _ = OSApp.Language._;

	// No switch here: crop steering is switched on and off under main functions,
	// saving a zone keeps the state the controller reports (cgConfig copies en)
	return "<div class='irx-card'>" +
		"<p class='irx-hint'>" + _( "Irrigation by substrate water content in phases: saturation shots from P1, maintenance shots until the end of the window, dryback outside of it. Shots appear in the log as program 253." ) + "</p>" +
		"</div>";
};

OSApp.IrrigationExt.cgRender = function( page, data, withSettings ) {
	var body = page.find( ".irx-body" );

	page.data( "irx", data );

	if ( withSettings || !body.find( ".irx-state" ).length ) {
		body.html( "<div class='irx-settings'></div><div class='irx-state'></div>" );
		body.find( ".irx-settings" ).html( OSApp.IrrigationExt.cgSettingsHtml() );
	}
	body.find( ".irx-state" ).html( OSApp.IrrigationExt.cgStateHtml( data ) );
	body.enhanceWithin();
};

OSApp.IrrigationExt.cgRefresh = function( page, withSettings ) {
	OSApp.IrrigationExt.request( "cg" ).then( function( data ) {
		$.mobile.loading( "hide" );
		OSApp.IrrigationExt.cgRender( page, data, withSettings );
	}, function() {
		$.mobile.loading( "hide" );
		if ( withSettings ) {
			OSApp.IrrigationExt.setBody( page, OSApp.IrrigationExt.unsupportedNotice() );
		}
	} );
};

OSApp.IrrigationExt.displayCropSteering = function() {
	var _ = OSApp.Language._,
		page = OSApp.IrrigationExt.openPage( {
			id: "cropsteering",
			title: _( "Crop Steering Setup" ),
			refresh: OSApp.IrrigationExt.cgRefresh,
			interval: 30000
		} );

	page.on( "click", ".irx-cg-add", function() {
		OSApp.IrrigationExt.cgEditZone( page, page.data( "irx" ), -1 );
		return false;
	} );

	page.on( "click", ".irx-cg-edit", function() {
		OSApp.IrrigationExt.cgEditZone( page, page.data( "irx" ), parseInt( $( this ).closest( ".irx-zone" ).data( "index" ), 10 ) );
		return false;
	} );

	page.on( "click", ".irx-cg-del", function() {
		var config = OSApp.IrrigationExt.cgConfig( page.data( "irx" ) ),
			index = parseInt( $( this ).closest( ".irx-zone" ).data( "index" ), 10 );

		OSApp.UIDom.areYouSure( _( "Are you sure you want to delete this zone?" ), OSApp.IrrigationExt.stationName( config.zones[ index ].sid ), function() {
			config.zones.splice( index, 1 );
			OSApp.IrrigationExt.cgSave( page, config );
		} );
		return false;
	} );

	page.on( "click", ".irx-cg-wizard", function() {
		OSApp.SensorWizard.open();
		return false;
	} );

	page.on( "click", ".irx-cg-functions", function() {
		OSApp.UIDom.changePage( "#mainfunctions" );
		return false;
	} );

	page.on( "click", ".irx-zone-settings", function() {
		OSApp.IrrigationExt.editZoneStation( parseInt( $( this ).data( "sid" ), 10 ), function() {
			OSApp.IrrigationExt.cgRefresh( page, false );
		} );
		return false;
	} );

	$.mobile.loading( "show" );

	// The editor shows strategy, dryback band and fill-up only when the
	// controller knows them, so that is settled before the first zone is drawn
	OSApp.IrrigationExt.loadSensors().then( function() {
		OSApp.CropSteeringMain.probe( function() {
			OSApp.IrrigationExt.cgRefresh( page, true );
		} );
	} );
};

// ============================================================================
// Water use per station (/fs)
// ============================================================================

OSApp.IrrigationExt.useTableHtml = function( data ) {
	var _ = OSApp.Language._,
		num = OSApp.IrrigationExt.num,
		precision = OSApp.Utils.getFlowPrecision(),
		stations = Array.isArray( data.stations ) ? data.stations : [],
		total = data.total || {},
		estimated = 0,
		html, i, row;

	if ( !stations.length ) {
		return OSApp.IrrigationExt.notice( _( "No station runs in this period." ) );
	}

	html = "<div class='irx-card irx-table-card'><table class='irx-table'>" +
		"<thead><tr>" +
			"<th>" + _( "Zone" ) + "</th>" +
			"<th>" + _( "Runs" ) + "</th>" +
			"<th>" + _( "Runtime" ) + "</th>" +
			"<th>" + _( "Volume" ) + "<small>L</small></th>" +
			"<th>" + _( "Avg. flow" ) + "<small>L/min</small></th>" +
		"</tr></thead><tbody>";

	for ( i = 0; i < stations.length; i++ ) {
		row = stations[ i ];
		estimated += parseInt( row.est, 10 ) || 0;
		html += "<tr>" +
			"<td>" + OSApp.IrrigationExt.stationName( row.sid ).replace( /([_/-])/g, "$1<wbr>" ) + "</td>" +
			"<td>" + ( parseInt( row.n, 10 ) || 0 ) + "</td>" +
			"<td>" + OSApp.IrrigationExt.formatDuration( row.dur ) + "</td>" +
			"<td" + ( row.est ? " class='irx-est'" : "" ) + ">" + ( row.est ? "≈ " : "" ) + num( row.vol, precision ) + ( row.est ? " *" : "" ) + "</td>" +
			"<td>" + num( row.avg, precision ) + "</td>" +
			"</tr>";
	}

	html += "</tbody><tfoot><tr>" +
			"<td>" + _( "Total" ) + "</td>" +
			"<td>" + ( parseInt( total.n, 10 ) || 0 ) + "</td>" +
			"<td>" + OSApp.IrrigationExt.formatDuration( total.dur ) + "</td>" +
			"<td>" + ( estimated ? "≈ " : "" ) + num( total.vol, precision ) + "</td>" +
			"<td></td>" +
		"</tr></tfoot></table></div>";

	if ( estimated ) {
		html += "<p class='irx-hint'>* " + _( "Includes runs without a metered volume (older firmware); their volume is estimated from flow rate and run time. Estimated runs:" ) + " " + estimated + "</p>";
	}

	html += "<p class='irx-hint'>" + _( "Period" ) + ": " + OSApp.IrrigationExt.formatDeviceTime( data.start ) + " - " + OSApp.IrrigationExt.formatDeviceTime( data.end ) + ". " +
		_( "When several stations run at the same time the volume is booked on the station that was switched on last." ) + "</p>";

	return html;
};

OSApp.IrrigationExt.useRefresh = function( page ) {
	var range = OSApp.IrrigationExt._useRange,
		target = page.find( ".irx-use" );

	$.mobile.loading( "show" );
	OSApp.IrrigationExt.request( "fs", { hist: range } ).then( function( data ) {
		$.mobile.loading( "hide" );
		target.html( OSApp.IrrigationExt.useTableHtml( data ) );
	}, function() {
		$.mobile.loading( "hide" );
		target.html( OSApp.IrrigationExt.unsupportedNotice() );
	} );
};

OSApp.IrrigationExt.displayWaterUse = function() {
	var _ = OSApp.Language._,
		ranges = [ 7, 30, 90 ],
		radios = "",
		page, i;

	if ( ranges.indexOf( OSApp.IrrigationExt._useRange ) === -1 ) {
		OSApp.IrrigationExt._useRange = 30;
	}

	for ( i = 0; i < ranges.length; i++ ) {
		radios += "<input type='radio' name='irx-use-range' id='irx-use-r" + ranges[ i ] + "' value='" + ranges[ i ] + "'" +
			( OSApp.IrrigationExt._useRange === ranges[ i ] ? " checked='checked'" : "" ) + ">" +
			"<label for='irx-use-r" + ranges[ i ] + "'>" + ranges[ i ] + " " + _( "Days" ) + "</label>";
	}

	page = OSApp.IrrigationExt.openPage( {
		id: "wateruse",
		title: _( "Water Use per Station" ),
		refresh: OSApp.IrrigationExt.useRefresh
	} );

	OSApp.IrrigationExt.setBody( page,
		"<div class='irx-range-bar'><fieldset data-role='controlgroup' data-type='horizontal' data-mini='true'>" + radios + "</fieldset></div>" +
		( OSApp.IrrigationExt.hasFlowSensor() ? "" :
			OSApp.IrrigationExt.notice( _( "No flow sensor is configured. Without a flow sensor on sensor input 1 only the run times are recorded." ), "irx-warn" ) ) +
		"<div class='irx-use'></div>" );

	page.on( "change", "input[name='irx-use-range']", function() {
		OSApp.IrrigationExt._useRange = parseInt( $( this ).val(), 10 );
		OSApp.IrrigationExt.useRefresh( page );
	} );

	OSApp.IrrigationExt.useRefresh( page );
};
