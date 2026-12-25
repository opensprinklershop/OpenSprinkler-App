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
OSApp.Sites = OSApp.Sites || {};

OSApp.Sites.isRootPath = function() {
	var path = window.location.pathname;
	path = path.replace(/\/index\.html$/, "").replace(/\/$/, "");

	// A page served by the controller itself (home.js) has already picked its
	// bundle and has no versions.json: no routing, connect directly. Its host may
	// still look like the hosted UI, e.g. 127.0.0.1:<port> through an SSH tunnel.
	if ( window.currLocal ) {
		return false;
	}

	// Only treat as root path if we are on a platform that supports multiple UI versions!
	var isVersionsSupported = (
		window.location.hostname.indexOf("opensprinklershop.de") !== -1 ||
		window.location.hostname === "localhost" ||
		window.location.hostname === "127.0.0.1" ||
		window.location.protocol === "file:" ||
		window.location.protocol.indexOf("app") === 0 ||
		window.location.protocol === "ionic:"
	);
	if (!isVersionsSupported) {
		return false;
	}

	return path === "" || path === "/";
};

OSApp.Sites.getCurrentBundleVersion = function() {
	var path = window.location.pathname.replace(/\/index\.html$/, "").replace(/\/$/, "");
	var m = path.match(/\/([0-9]+\.[0-9]+\.[0-9]+(\.[0-9]+)?|dev)$/);
	return m ? m[1] : null;
};

OSApp.Sites.getKnownFallbackVersion = function(versions) {
	var fromPath = OSApp.Sites.getCurrentBundleVersion();
	if ( fromPath ) {
		return fromPath;
	}

	var cached = localStorage.getItem( "last_ui_version" );
	if ( cached ) {
		return cached;
	}

	if ( Array.isArray( versions ) ) {
		var releaseVersions = versions.filter(function(v) {
			return typeof v === "string" && v !== "dev";
		});
		if ( releaseVersions.length > 0 ) {
			return releaseVersions[0];
		}
	}

	return "2.4.0.224";
};

OSApp.Sites.mapFirmwareToUIVersion = function(fwv, versions, fwm) {
	versions = Array.isArray( versions ) ? versions : [];
	if (!fwv) {
		return null;
	}

	// 2.2.1 and below (fwv < 221) should use 2.2.1 legacy
	if (fwv < 221) {
		return "2.2.1";
	}

	// Firmware 2.2.1: dedizierter Build-Ordner (z.B. 2.2.1.5) falls vorhanden, sonst 2.2.1
	if (fwv === 221) {
		var fwm221 = (typeof fwm === "number" || (typeof fwm === "string" && fwm !== "")) ? ("2.2.1." + fwm) : "";
		return (fwm221 && versions.indexOf(fwm221) !== -1) ? fwm221 : "2.2.1";
	}

	var major = Math.floor(fwv / 100);
	var minor = Math.floor((fwv % 100) / 10);
	var patch = fwv % 10;
	var fwvStr = major + "." + minor + "." + patch;
	var build = parseInt(fwm, 10);

	// Exact bundle for this build.
	if (!isNaN(build) && versions.indexOf(fwvStr + "." + build) !== -1) {
		return fwvStr + "." + build;
	}

	var snapshots = versions.filter(function(v) { return v.indexOf(fwvStr + ".") === 0; })
		.map(function(v) { return { v: v, n: parseInt(v.split(".")[3], 10) }; })
		.filter(function(x) { return !isNaN(x.n); })
		.sort(function(a, b) { return a.n - b.n; });

	if (!snapshots.length) {
		return versions.indexOf(fwvStr) !== -1 ? fwvStr : null;
	}

	// Without a build number the right snapshot cannot be told (the firmware only
	// omits it when the password was not accepted). Do not guess the newest one:
	// a UI newer than the firmware calls endpoints the firmware does not have.
	if (isNaN(build)) {
		return null;
	}

	var newest = snapshots[snapshots.length - 1];
	if (build > newest.n) {
		// Firmware newer than every snapshot (development build): an older snapshot
		// would miss its features, use the current build when it is published.
		return versions.indexOf("dev") !== -1 ? "dev" : newest.v;
	}

	// Otherwise the closest snapshot that is not newer than the firmware.
	var older = snapshots.filter(function(x) { return x.n < build; });
	return older.length ? older[older.length - 1].v : snapshots[0].v;
};

// Point OSApp.currentSession at a stored site (token/OTC server, address,
// password, SSL prefix, HTTP auth, 1.8.3 flag). Shared by the connect paths.
OSApp.Sites.applySiteToSession = function( name, site ) {
	OSApp.currentSession.currentSite = name;
	OSApp.currentSession.token = site.os_token;
	OSApp.currentSession.otcServer = site.os_otc_server || OSApp.Utils.DEFAULT_OTC_SERVER;

	OSApp.currentSession.ip = site.os_ip;
	OSApp.currentSession.pass = site.os_pw;
	if ( !OSApp.currentSession.pass ) {
		// Password entered on the site manager but not saved: the root
		// bundle leaves it here for this browser session (see routeToVersion).
		try { OSApp.currentSession.pass = sessionStorage.getItem( "os_session_pw:" + name ) || ""; } catch ( err ) { void err; }
	}

	OSApp.currentSession.prefix = ( typeof site.ssl !== "undefined" && site.ssl === "1" ) ? "https://" : "http://";

	if ( OSApp.Firmware && typeof OSApp.Firmware.normalizeDirectHost === "function" ) {
		OSApp.currentSession.ip = OSApp.Firmware.normalizeDirectHost( OSApp.currentSession.ip, OSApp.currentSession.prefix );
	}

	if ( typeof site.auth_user !== "undefined" && typeof site.auth_pw !== "undefined" ) {
		OSApp.currentSession.auth = true;
		OSApp.currentSession.authUser = site.auth_user;
		OSApp.currentSession.authPass = site.auth_pw;
	} else {
		OSApp.currentSession.auth = false;
	}

	OSApp.currentSession.fw183 = !!site.is183;
};

// Timeout (ms) for the first /jo probe when connecting to a site. Slow paths
// (SSH tunnel chains, roaming mobile links) can exceed the 20 s default, so it
// is configurable without a rebuild: open the UI once with
// ?connect_timeout=<seconds> (the value is stored) or set the localStorage key
// "connect_timeout" (seconds). Range 5..120 s. index.html uses the same rule.
OSApp.Sites.getConnectTimeout = function() {
	var seconds = NaN;
	try {
		var match = /[?&#]connect_timeout=(\d+)/.exec( window.location.search + window.location.hash );
		if ( match ) {
			seconds = parseInt( match[ 1 ], 10 );
			localStorage.setItem( "connect_timeout", String( seconds ) );
		} else {
			seconds = parseInt( localStorage.getItem( "connect_timeout" ) || "", 10 );
		}
	} catch ( err ) { void err; }
	if ( isNaN( seconds ) || seconds <= 0 ) {
		seconds = 20;
	}
	return Math.min( 120, Math.max( 5, seconds ) ) * 1000;
};

// Last successfully loaded interface version catalog (versions.json). When the
// catalog cannot be fetched (slow or flaky link, host briefly unreachable) the
// connect continues with the last known list instead of failing; the mapping
// of firmware build to snapshot is the same. Shared with the fast path in
// index.html through the localStorage key "ui_versions_catalog".
OSApp.Sites.cacheVersionCatalog = function( vData ) {
	try {
		if ( vData && Array.isArray( vData.versions ) ) {
			localStorage.setItem( "ui_versions_catalog", JSON.stringify( { versions: vData.versions, "default": vData[ "default" ] } ) );
		}
	} catch ( err ) { void err; }
};

OSApp.Sites.cachedVersionCatalog = function() {
	try {
		var raw = localStorage.getItem( "ui_versions_catalog" ),
			data = raw ? JSON.parse( raw ) : null;
		return ( data && Array.isArray( data.versions ) ) ? data : null;
	} catch ( err ) {
		void err;
		return null;
	}
};

OSApp.Sites.routeToVersion = function(newsite, siteData, forceDefault) {
	// A plain-http controller is unreachable from this https page. Probing it only
	// fails, and the fallback would then drop the user into an arbitrary version
	// folder. Explain the problem instead of guessing a UI version.
	if ( OSApp.Utils.isMixedContentBlocked( siteData ) ) {
		$.mobile.loading( "hide" );
		OSApp.Sites.showMixedContentHelp( newsite );
		return;
	}

	$.mobile.loading( "show", {
		html: "<h1>" + OSApp.Language._( "Connecting..." ) + "</h1>",
		textVisible: true,
		theme: "b"
	} );

	var origin = window.location.origin;
	if (!origin || origin === "null") {
		origin = window.location.protocol + "//" + window.location.host;
	}
	var path = window.location.pathname;
	if (path.endsWith("/index.html")) {
		path = path.substring(0, path.length - 10);
	}
	if (path.length > 1 && path.endsWith("/")) {
		path = path.slice(0, -1);
	}
	path = path.replace(/\/([0-9]+\.[0-9]+\.[0-9]+(\.[0-9]+)?|dev)$/, "");
	var baseHref = origin + (path.endsWith("/") ? path : path + "/");
	var connectInCurrentBundle = function() {
		$.mobile.loading( "hide" );
		localStorage.removeItem( "show_sites" );

		// Load the controller with this bundle directly. Going through
		// updateSite() would call routeToVersion() again on the root path and
		// loop forever whenever the target folder is missing: the mobile apps
		// bundle the released snapshots only, not "dev", so any firmware newer
		// than the newest snapshot ends up here.
		OSApp.Storage.get( "sites", function( data ) {
			var sites = OSApp.Sites.parseSites( data.sites );
			if ( !sites[ newsite ] ) {
				OSApp.UIDom.changePage( "#site-control", { transition: "none" } );
				return;
			}
			OSApp.Storage.set( { "current_site": newsite }, function() {
				OSApp.Sites.applySiteToSession( newsite, sites[ newsite ] );
				OSApp.Sites.updateSiteList( Object.keys( sites ), newsite );
				OSApp.Sites.newLoad();
			} );
		} );
	};
	var resolveFallbackVersion = function( done ) {
		var preferred = OSApp.Sites.getKnownFallbackVersion();
		$.ajax( {
			url: "versions.json",
			type: "GET",
			dataType: "json",
			timeout: 5000
		} ).then( function( vData ) {
			var versions = ( vData && Array.isArray( vData.versions ) ) ? vData.versions : [];
			if ( versions.indexOf( preferred ) !== -1 ) {
				done( preferred );
				return;
			}

			var firstRelease = versions.find( function( v ) {
				return typeof v === "string" && v !== "dev";
			} );
			if ( firstRelease ) {
				done( firstRelease );
				return;
			}

			done( preferred );
		}, function() {
			done( preferred );
		} );
	};
	var navigateToVersion = function( targetVersion, skipCopy ) {
		var targetHref = baseHref + targetVersion + "/index.html";

		// The apps may hold an updated copy of this snapshot (js/ui-updater.js).
		// Probe it like a bundled folder; if it is gone, use the bundled one.
		var copyHref = ( !skipCopy && window.OSUIUpdater ) ? window.OSUIUpdater.resolve( targetVersion ) : null;
		if ( copyHref ) {
			$.ajax( {
				url: copyHref,
				type: "GET",
				dataType: "text",
				timeout: 3000,
				cache: false
			} ).then( function( html ) {
				if ( !html ) {
					navigateToVersion( targetVersion, true );
					return;
				}
				$.mobile.loading( "hide" );
				localStorage.removeItem( "show_sites" );
				window.location.href = copyHref;
			}, function() {
				navigateToVersion( targetVersion, true );
			} );
			return;
		}

		// On opensprinklershop.de we know the versioned folders are present.
		// For all other hosts (localhost, 127.0.0.1, WKWebView, cordova, file:, etc.),
		// probe first and fallback to connecting in the current bundle if the folders are absent.
		if ( window.location.hostname.indexOf("opensprinklershop.de") === -1 ) {
			$.ajax( {
				url: targetVersion + "/index.html",
				type: "GET",
				dataType: "text",
				timeout: 2000,
				cache: false
			} ).then( function() {
				$.mobile.loading( "hide" );
				localStorage.removeItem("show_sites");
				window.location.href = targetHref;
			}, function() {
				connectInCurrentBundle();
			} );
			return;
		}

		$.mobile.loading( "hide" );
		localStorage.removeItem("show_sites");
		window.location.href = targetHref;
	};

	if (forceDefault || !siteData) {
		resolveFallbackVersion( function( fallbackVer ) {
			navigateToVersion( fallbackVer );
		} );
		return;
	}

	var stayHere = function( message ) {
		$.mobile.loading( "hide" );
		if ( $( ".ui-page-active" ).attr( "id" ) !== "site-control" ) {
			OSApp.UIDom.changePage( "#site-control", { transition: "none" } );
		}
		if ( message ) {
			OSApp.Errors.showError( message, 4000 );
		}
	};

	var prefix = siteData.ssl === "1" ? "https://" : "http://",
		normalizedIp = ( OSApp.Firmware && typeof OSApp.Firmware.normalizeDirectHost === "function" ) ? OSApp.Firmware.normalizeDirectHost( siteData.os_ip, prefix ) : siteData.os_ip,
		urlDest = "/jo?pw=" + encodeURIComponent( siteData.os_pw ),
		url = siteData.os_token ? OSApp.Utils.otcForwardBase( siteData.os_token, siteData.os_otc_server ) + urlDest : prefix + normalizedIp + urlDest;

	// The password dialog (OSApp.Network.changePassword -> checkPW) and the
	// mixed-content help read the target from the session. Callers other than
	// updateSite (the boot-time auto connect, submitNewSite) may not have set it.
	OSApp.currentSession.currentSite = newsite;
	OSApp.currentSession.token = siteData.os_token;
	OSApp.currentSession.otcServer = siteData.os_otc_server || OSApp.Utils.DEFAULT_OTC_SERVER;
	OSApp.currentSession.ip = normalizedIp;
	OSApp.currentSession.prefix = prefix;
	OSApp.currentSession.pass = siteData.os_pw;
	if ( typeof siteData.auth_user !== "undefined" && typeof siteData.auth_pw !== "undefined" ) {
		OSApp.currentSession.auth = true;
		OSApp.currentSession.authUser = siteData.auth_user;
		OSApp.currentSession.authPass = siteData.auth_pw;
	} else {
		OSApp.currentSession.auth = false;
	}
	// This routine produces its own messages; drop a notice the fast path may
	// have left for the site manager so it is not shown later, out of context.
	try { localStorage.removeItem( "fastpath_notice" ); } catch ( err ) { void err; }

	$.ajax( {
		url: url,
		type: "GET",
		dataType: "json",
		timeout: OSApp.Sites.getConnectTimeout(),
		beforeSend: function( xhr ) {
			if ( !siteData.os_token && typeof siteData.auth_user !== "undefined" && typeof siteData.auth_pw !== "undefined" ) {
				xhr.setRequestHeader( "Authorization", "Basic " + btoa( siteData.auth_user + ":" + siteData.auth_pw ) );
			}
		}
	} ).then(
		function( options ) {
			if ( OSApp.Firmware.isUnauthorizedOptions( options ) ) {
				// A rejected password is answered with 200 and only {"fwv"}: there is
				// no build number to route on. Ask for the password and try again.
				$.mobile.loading( "hide" );
				OSApp.Network.changePassword( {
					fixIncorrect: true,
					name: newsite,
					callback: function() {
						// The dialog keeps the accepted password in the session; it is only
						// written to the site when "Save Password" was ticked.
						OSApp.Storage.get( "sites", function( data ) {
							var sites = OSApp.Sites.parseSites( data.sites );
							if ( sites[ newsite ] ) {
								if ( !sites[ newsite ].os_pw && OSApp.currentSession.pass ) {
									// Not saved: hand it to the bundle we forward to for this
									// browser session only, so it does not have to ask again.
									try { sessionStorage.setItem( "os_session_pw:" + newsite, OSApp.currentSession.pass ); } catch ( err ) { void err; }
								}
								OSApp.Sites.routeToVersion( newsite, $.extend( {}, sites[ newsite ], { os_pw: OSApp.currentSession.pass } ) );
							}
						} );
					},
					cancel: function() { stayHere(); }
				} );
				return;
			}

			var fwv = options.fwv;
			var fwm = options.fwm;
			var useCatalog = function( vData ) {
				// Snapshots that only exist as an updated copy, and the firmware the
				// updater should look up a snapshot for (js/ui-updater.js).
				var knownVersions = vData.versions || [];
				try {
					localStorage.setItem( "ui_last_fw", JSON.stringify( { fwv: fwv, fwm: fwm } ) );
					if ( window.OSUIUpdater ) {
						knownVersions = knownVersions.concat( window.OSUIUpdater.extraVersions() );
					}
				} catch ( err ) { void err; }
				var targetVersion = OSApp.Sites.mapFirmwareToUIVersion( fwv, knownVersions, fwm );
				if ( !targetVersion ) {
					stayHere( OSApp.Language._( "The firmware version of" ) + " " + newsite + " " +
						OSApp.Language._( "is unknown, so the matching interface cannot be chosen. Please check the device." ) );
					return;
				}
				localStorage.setItem( "last_ui_version", targetVersion );
				navigateToVersion( targetVersion );
			};
			$.ajax( {
				url: "versions.json",
				type: "GET",
				dataType: "json",
				timeout: OSApp.Sites.getConnectTimeout(),
				cache: false
			} ).then(
				function( vData ) {
					if ( vData && Array.isArray( vData.versions ) ) {
						OSApp.Sites.cacheVersionCatalog( vData );
						useCatalog( vData );
						return;
					}
					var cachedBad = OSApp.Sites.cachedVersionCatalog();
					if ( cachedBad ) {
						useCatalog( cachedBad );
						return;
					}
					stayHere( OSApp.Language._( "The interface version catalog could not be loaded. Please try again." ) );
				},
				function() {
					// Catalog not loadable right now: the last known one is good enough
					// to pick the snapshot; only without any known catalog give up.
					var cached = OSApp.Sites.cachedVersionCatalog();
					if ( cached ) {
						useCatalog( cached );
						return;
					}
					stayHere( OSApp.Language._( "The interface version catalog could not be loaded. Please try again." ) );
				}
			);
		},
		function() {
			// Device not reachable: say so and stay in the site manager instead of
			// guessing a version.
			stayHere( OSApp.Language._( "Unable to connect to" ) + " " + newsite );
		}
	);
};

OSApp.Sites.displayPage = function() {
	var page = $( "<div data-role='page' id='site-control'>" +
			"<div class='ui-content'>" +
			"</div>" +
			"</div>" ),
		statusCheckTimer = null,
		makeStart = function() {
			var finish = function() {
				$( "#header" ).show();
				$( "#header .header-menu-btn" ).remove();
				$( "#header .site-login-btn" ).show();
				$( "#footer, #footer-menu" ).hide();
			};

			if ( page.hasClass( "ui-page-active" ) ) {
				finish();
			} else {
				page.one( "pagebeforeshow", function( e ) {
					e.stopImmediatePropagation();
					finish();
				} );
			}

			page.on( "swiperight swipeleft", function( e ) {
				e.stopImmediatePropagation();
			} );

			document.title = "OpenSprinkler";

			// The fast path in index.html aborts an auto-connect it knows the browser
			// will block and leaves a marker. Explain it here instead of leaving the
			// user in front of a silent site list.
			try {
				var blockedSite = localStorage.getItem( "mixed_content_site" );
				if ( blockedSite ) {
					localStorage.removeItem( "mixed_content_site" );
					setTimeout( function() {
						OSApp.Sites.showMixedContentHelp( blockedSite );
					}, 600 );
				}
				// "<reason>:<site>" written by the fast path when it gave up on an
				// automatic connect (wrong password, device unreachable, unknown version).
				var notice = localStorage.getItem( "fastpath_notice" );
				if ( notice ) {
					localStorage.removeItem( "fastpath_notice" );
					var reason = notice.split( ":" )[ 0 ], siteName = notice.slice( reason.length + 1 ), text = "";
					if ( reason === "auth" ) {
						text = OSApp.Language._( "Incorrect password for " ) + siteName + ". " + OSApp.Language._( "Please re-enter password to try again." );
					} else if ( reason === "noversion" ) {
						text = OSApp.Language._( "The firmware version of" ) + " " + siteName + " " + OSApp.Language._( "is unknown, so the matching interface cannot be chosen. Please check the device." );
					} else if ( reason === "unreachable" ) {
						text = OSApp.Language._( "Unable to connect to" ) + " " + siteName;
					}
					if ( text ) {
						setTimeout( function() { OSApp.Errors.showError( text, 4000 ); }, 600 );
					}
				}
			} catch ( err ) { void err; }
		},
		popup = $( "<div data-role='popup' id='addsite' data-theme='b'>" +
			"<ul data-role='listview'>" +
			"<li data-icon='false'>" +
			"<a href='#' id='site-add-scan'>" + OSApp.Language._( "Scan For Device" ) + "</a>" +
			"</li>" +
			"<li data-icon='false'>" +
			"<a href='#' id='site-add-manual'>" + OSApp.Language._( "Manually Add Device" ) + "</a>" +
			"</li>" +
			"<li data-icon='false'>" +
			"<a href='#' id='site-add-setup'>" + OSApp.Language._( "Setup Assistant" ) + "</a>" +
			"</li>" +
			"</ul>" +
			"</div>" ),
		sites, header, total;

	popup.find( "#site-add-scan" ).on( "click", function() {
		popup.popup( "close" );
		OSApp.Network.startScan();
		return false;
	} );

	popup.find( "#site-add-manual" ).on( "click", function() {
		OSApp.Sites.showAddNew( false, true );
		return false;
	} );

	popup.find( "#site-add-setup" ).on( "click", function() {
		popup.one( "popupafterclose", function() {
			OSApp.Welcome.showSetupWizard();
		} ).popup( "close" );
		return false;
	} );

	page.on( "pagehide", function() {
		if ( statusCheckTimer ) {
			clearTimeout( statusCheckTimer );
			statusCheckTimer = null;
		}

		// "pagehide" can reach this page more than once (overlapping page changes).
		// jQM throws on a popup that is already destroyed, which would abort the page change.
		if ( popup.data( "mobile-popup" ) ) {
			popup.popup( "destroy" );
		}
		popup.detach();
		page.detach();
	} );

	// Refresh content when page is shown
	page.on( "pagebeforeshow", function() {
		if ( page.hasClass( "ui-page-active" ) ) {
			updateContent();
		}
	} );

	$( "html" ).on( "siterefresh", function() {
		if ( page.hasClass( "ui-page-active" ) ) {
			updateContent();
		}
	} );

	function updateContent() {
		OSApp.Storage.get( [ "sites", "current_site", "cloudToken" ], function( data ) {
			sites = OSApp.Sites.parseSites( data.sites );

			if ( $.isEmptyObject( sites ) ) {
				if ( typeof data.cloudToken !== "string" ) {
					OSApp.UIDom.changePage( "#start" );

					return;
				} else {
					makeStart();
					page.find( ".ui-content" ).html( "<p class='center'>" +
						OSApp.Language._( "Please add a site by tapping the 'Add' button in the top right corner." ) +
						"</p>" );
				}
			} else {
				var list = "<div data-role='collapsible-set'>",
					siteNames = [],
					i = 0;

				total = Object.keys( sites ).length;

				if ( !OSApp.currentSession.isControllerConnected() || !total || !( data.current_site in sites ) ) {
					makeStart();
				}

				sites = OSApp.Utils.sortObj( sites );

				$.each( sites, function( a, b ) {
					siteNames.push( a );

					a = OSApp.Utils.htmlEscape( a );

					list += "<fieldset " + ( ( total === 1 ) ? "data-collapsed='false'" : "" ) + " id='site-" + i + "' data-role='collapsible'>" +
						"<h3>" +
						"<a class='ui-btn ui-btn-corner-all connectnow yellow' data-site='" + i + "' href='#'>" +
						OSApp.Language._( "connect" ) +
						"</a>" +
						a + "</h3>" +
						"<form data-site='" + i + "' novalidate>" +
						"<div class='ui-field-contain'>" +
						"<label for='cnm-" + i + "'>" + OSApp.Language._( "Change Name" ) + "</label><input id='cnm-" + i + "' type='text' value='" + a + "'>" +
						"</div>" +
						( b.os_token ? "" : "<div class='ui-field-contain'>" +
							"<label for='cip-" + i + "'>" + OSApp.Language._( "Change IP/URL" ) + "</label><input id='cip-" + i + "' type='text' inputmode='url' value='" + b.os_ip +
							"' autocomplete='off' autocorrect='off' autocapitalize='off' pattern='' spellcheck='false'>" +
							"</div>" ) +
						( b.os_token ? "<div class='ui-field-contain'>" +
							"<label for='ctoken-" + i + "'>" + OSApp.Language._( "Change Token" ) + "</label><input id='ctoken-" + i + "' type='text' value='" + b.os_token +
							"' autocomplete='off' autocorrect='off' autocapitalize='off' pattern='' spellcheck='false'>" +
							"</div>" : "" ) +
						( b.os_token ? "<div class='ui-field-contain'>" +
							"<label for='cotcserver-" + i + "'>" + OSApp.Language._( "OTC Server" ) + "</label>" +
							OSApp.Utils.buildOtcServerSelectHtml( "cotcserver-" + i, b.os_otc_server, b.os_otc_port ) +
							"</div>" : "" ) +
						"<div class='ui-field-contain'>" +
						"<label for='cpw-" + i + "'>" + OSApp.Language._( "Change Password" ) + "</label><input id='cpw-" + i + "' type='password'>" +
						"</div>" +
						( b.os_token ? "" : "<fieldset data-mini='true' data-role='collapsible'>" +
							"<h3>" +
							"<span style='line-height:23px'>" + OSApp.Language._( "Advanced" ) + "</span>" +
							"<button data-helptext='" +
							OSApp.Language._( "These options are only for an OpenSprinkler behind a proxy capable of SSL and/or Basic Authentication." ) +
							"' class='collapsible-button-right help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
							"</h3>" +
							"<label for='usessl-" + i + "'>" +
							"<input data-mini='true' type='checkbox' id='usessl-" + i + "' name='usessl-" + i + "'" +
							( typeof b.ssl !== "undefined" && b.ssl === "1" ? " checked='checked'" : "" ) + ">" +
							OSApp.Language._( "Use SSL" ) +
							"</label>" +
							"<a data-role='button' data-mini='true' class='ssl-cert-btn' data-ip='" + b.os_ip + "' href='#'>" +
							OSApp.Language._( "Trust Certificate" ) + "</a>" +
							"<label for='useauth-" + i + "'>" +
							"<input class='useauth' data-user='" + b.auth_user + "' data-pw='" + b.auth_pw +
							"' data-mini='true' type='checkbox' id='useauth-" + i + "' name='useauth-" + i + "'" +
							( typeof b.auth_user !== "undefined" && typeof b.auth_pw !== "undefined" ? " checked='checked'" : "" ) + ">" +
							OSApp.Language._( "Use Auth" ) +
							"</label>" +
							"</fieldset>" ) +
						"<input class='submit' type='submit' value='" + OSApp.Language._( "Save Changes to" ) + " " + a + "'>" +
						"<a data-role='button' class='deletesite' data-site='" + i + "' href='#' data-theme='b'>" + OSApp.Language._( "Delete" ) + " " + a + "</a>" +
						( b.os_token ? "" : "<a data-role='button' class='add-otc-connection' data-site='" + i + "' href='#' data-theme='a'>" + OSApp.Language._( "Add OTC Connection" ) + "</a>" ) +
						"</form>" +
						"</fieldset>";

					OSApp.Sites.testSite( b, i, function( id, result, data ) {
						var connectBtn = page.find( "#site-" + id + " .connectnow" );
						connectBtn.removeClass( "yellow" ).addClass( result ? "green" : "red" );
						if ( result && data && typeof data.fwv === "number" ) {
							var major = Math.floor(data.fwv / 100);
							var minor = Math.floor((data.fwv % 100) / 10);
							var patch = data.fwv % 10;
							var bld = data.fwm ? "(" + data.fwm + ")" : "";
							var vText = major + "." + minor + "." + patch + bld;

							// If header is collapsed or expanded, we can display it next to the title or inside
							var collHeader = page.find( "#site-" + id + " h3 .ui-collapsible-heading-toggle" );
							if ( collHeader.length && collHeader.find(".fw-ver-badge").length === 0 ) {
								collHeader.append("<span class='fw-ver-badge' style='float:right; font-size: 0.75em; color: gray; margin-right: 10px; font-weight: normal; line-height: 25px;'>FW: " + vText + "</span>");
							}
						}
					} );

					i++;
				} );

				list = $( list + "</div>" );

				// Start periodic status check only if no device is connected
				if ( statusCheckTimer ) {
					clearTimeout( statusCheckTimer );
					statusCheckTimer = null;
				}

				if ( !OSApp.currentSession.isControllerConnected() ) {
					var scheduleNextCheck = function() {
						statusCheckTimer = setTimeout( function() {
							if ( page.hasClass( "ui-page-active" ) && !OSApp.currentSession.isControllerConnected() ) {
								// Re-check all sites
								var index = 0;
								$.each( sites, function( name, siteData ) {
									OSApp.Sites.testSite( siteData, index, function( id, result, data ) {
										var connectBtn = page.find( "#site-" + id + " .connectnow" );
										connectBtn.removeClass( "yellow green red" ).addClass( result ? "green" : "red" );
										if ( result && data && typeof data.fwv === "number" ) {
											var major = Math.floor(data.fwv / 100);
											var minor = Math.floor((data.fwv % 100) / 10);
											var patch = data.fwv % 10;
											var bld = data.fwm ? "(" + data.fwm + ")" : "";
											var vText = major + "." + minor + "." + patch + bld;

											var collHeader = page.find( "#site-" + id + " h3 .ui-collapsible-heading-toggle" );
											if ( collHeader.length ) {
												collHeader.find(".fw-ver-badge").remove();
												collHeader.append("<span class='fw-ver-badge' style='float:right; font-size: 0.75em; color: gray; margin-right: 10px; font-weight: normal; line-height: 25px;'>FW: " + vText + "</span>");
											}
										}
									} );
									index++;
								} );
								// Schedule next check
								scheduleNextCheck();
							}
						}, 10000 );
					};
					scheduleNextCheck();
				}

				list.find( "form" ).one( "change input", function() {
					$( this ).find( ".submit" ).addClass( "hasChanges" );
				} );

				var bindOtcSelect = function(sel, cIdx) {
					void cIdx;
					var applySel = function() {
						var opt = sel.find("option:selected");
						if (opt.val() === "edit_list") {
							OSApp.Utils.showOtcServerManager(function() {
								var prevVal = sel.val();
								sel.html( $(OSApp.Utils.buildOtcServerSelectHtml("dummy", null, null)).html() );
								if (prevVal && prevVal !== "edit_list") {
									sel.val(prevVal);
								}
								try { sel.selectmenu("refresh", true); } catch(err) { void err; }
								applySel();
							});
							return;
						}
					};
					sel.on("change", function() { applySel(); });
					applySel();
				};

				list.find( "select[id^='cotcserver-']" ).each(function() {
					var cIdx = $(this).attr("id").split("-")[1];
					bindOtcSelect($(this), cIdx);
				});

				list.find( ".connectnow" ).on( "click", function() {
					OSApp.Sites.updateSite( siteNames[ $( this ).data( "site" ) ], { goSprinklers: true } );
					return false;
				} );

				list.find( ".help-icon" ).on( "click", OSApp.UIDom.showHelpText );

				list.find( ".useauth" ).on( "change", function() {
					var el = $( this );

					if ( el.is( ":checked" ) ) {
						var popup = $( "<div data-role='popup' data-theme='a'>" +
								"<form method='post' class='ui-content' novalidate>" +
								"<label for='auth_user'>" + OSApp.Language._( "Username:" ) + "</label>" +
								"<input autocomplete='off' autocorrect='off' autocapitalize='off' " +
								"spellcheck='false' type='text' name='auth_user' id='auth_user'>" +
								"<label for='auth_pw'>" + OSApp.Language._( "Password:" ) + "</label>" +
								"<input type='password' name='auth_pw' id='auth_pw'>" +
								"<input type='submit' class='submit' value='" + OSApp.Language._( "Submit" ) + "'>" +
								"</form>" +
								"</div>" ).enhanceWithin(),
							didSubmit = false;

						popup.find( ".submit" ).on( "click", function() {
							el.data( {
								user: popup.find( "#auth_user" ).val(),
								pw: popup.find( "#auth_pw" ).val()
							} );

							didSubmit = true;
							popup.popup( "close" );
							return false;
						} );

						popup.one( "popupafterclose", function() {
							if ( !didSubmit ) {
								el.attr( "checked", false ).checkboxradio( "refresh" );
							}
						} );

						OSApp.UIDom.openPopup( popup );
					} else {
						el.data( {
							user: "",
							pw: ""
						} );
					}
				} );

				list.find( "form" ).on( "submit", function() {
					var form = $( this ),
						id = form.data( "site" ),
						site = siteNames[ id ],
						ip = sites[ site ].os_token ? "" : list.find( "#cip-" + id ).val().replace(/\/$/, ""),
						token = sites[ site ].os_token ? list.find( "#ctoken-" + id ).val().trim() : "",
						pw = list.find( "#cpw-" + id ).val(),
						nm = list.find( "#cnm-" + id ).val(),
						useauth = list.find( "#useauth-" + id ).is( ":checked" ),
						usessl = list.find( "#usessl-" + id ).is( ":checked" ) ? "1" : undefined,
						authUser = list.find( "#useauth-" + id ).data( "user" ),
						authPass = list.find( "#useauth-" + id ).data( "pw" );

					var otcServer = "", otcPort = NaN;
					if ( sites[ site ].os_token ) {
						var selOpt = list.find( "#cotcserver-" + id + " option:selected" );
						otcServer = String( selOpt.data( "server" ) );
						otcPort = OSApp.Utils.deriveOtcPort( otcServer );
					}

					var needsReconnect = ( ip !== "" && ip !== sites[ site ].os_ip ) ||
							usessl !== sites[ site ].ssl ||
							authUser !== sites[ site ].auth_user ||
							authPass !== sites[ site ].auth_pw,
						isCurrent = ( site === data.current_site ),
						rename = ( nm !== "" && nm !== site );

					form.find( ".submit" ).removeClass( "hasChanges" );

					if ( useauth ) {
						sites[ site ].auth_user = authUser;
						sites[ site ].auth_pw = authPass;
					} else {
						delete sites[ site ].auth_user;
						delete sites[ site ].auth_pw;
					}

					if ( usessl === "1" ) {
						sites[ site ].ssl = usessl;
					} else {
						delete sites[ site ].ssl;
					}

					if ( ip !== "" && ip !== sites[ site ].os_ip ) {
						sites[ site ].os_ip = ip;
					}
					var tokenInval = false;
					var tokenChanged = false;
					if ( token !== "" && token !== sites[ site ].os_token ) {
						if ( OSApp.Utils.isOtcTokenFormat( token ) ) {
							sites[ site ].os_token = token;
							tokenChanged = true;
						} else {
							tokenInval = true;
							OSApp.Errors.showError( OSApp.Language._( "Invalid new OTC token. Any other changes were made successfully." ) );
						}
					}
					if ( sites[ site ].os_token ) {
						if ( otcServer && otcServer !== OSApp.Utils.DEFAULT_OTC_SERVER ) {
							if ( otcServer !== sites[ site ].os_otc_server ) {
								tokenChanged = true;
							}
							sites[ site ].os_otc_server = otcServer;
						} else {
							if ( sites[ site ].os_otc_server ) {
								tokenChanged = true;
							}
							delete sites[ site ].os_otc_server;
						}
						if ( !isNaN( otcPort ) && otcPort !== OSApp.Utils.DEFAULT_OTC_PORT ) {
							sites[ site ].os_otc_port = otcPort;
						} else {
							delete sites[ site ].os_otc_port;
						}
					}
					if ( pw !== "" && pw !== sites[ site ].os_pw ) {
						if ( OSApp.Utils.isMD5( sites[ site ].os_pw ) ) {
							pw = md5( pw );
						}
						sites[ site ].os_pw = pw;
					}
					if ( rename ) {
						sites[ nm ] = sites[ site ];
						delete sites[ site ];
						site = nm;
						if ( isCurrent ) {
							OSApp.Storage.set( { "current_site": site } );
							data.current_site = site;
						}
						OSApp.Sites.updateSiteList( Object.keys( sites ), data.current_site );

						//OSApp.Firmware.sendToOS( "/cv?pw=&cn=" + data.current_site );
					}

					OSApp.Storage.set( { "sites":JSON.stringify( sites ) }, () => OSApp.Network.cloudSaveSites() );

					if (!tokenInval) OSApp.Errors.showError( OSApp.Language._( "Site updated successfully" ) );

					if ( site === data.current_site ) {
						if ( pw !== "" ) {
							OSApp.currentSession.pass = pw;
						}
						if ( tokenChanged ) {
							OSApp.currentSession.token = sites[ site ].os_token;
							OSApp.currentSession.otcServer = sites[ site ].os_otc_server || OSApp.Utils.DEFAULT_OTC_SERVER;
						}
						if ( needsReconnect || tokenChanged ) {
							OSApp.Sites.checkConfigured();
						}
					}

					if ( rename && !form.find( ".submit" ).hasClass( "preventUpdate" ) ) {
						updateContent();
					}

					return false;
				} );

				list.find( ".deletesite" ).on( "click", function() {
					var site = siteNames[ $( this ).data( "site" ) ];
					OSApp.UIDom.areYouSure( OSApp.Language._( "Are you sure you want to delete " ) + site + "?", "", function() {
						if ( $( "#site-selector" ).val() === site ) {
							makeStart();
						}

						delete sites[ site ];
						OSApp.Storage.set( { "sites": JSON.stringify( sites ) }, function() {
							OSApp.Network.cloudSaveSites();
							OSApp.Sites.updateSiteList( Object.keys( sites ), data.current_site );
							if ( $.isEmptyObject( sites ) ) {
								OSApp.Storage.get( "cloudToken", function() {
									if ( data.cloudToken === null || data.cloudToken === undefined ) {
										OSApp.currentSession.ip = "";
										OSApp.currentSession.pass = "";
										OSApp.UIDom.changePage( "#start" );
										return;
									}
								} );
							} else {
								updateContent();
								OSApp.Errors.showError( OSApp.Language._( "Site deleted successfully" ) );
							}
							return false;
						} );
					} );
					return false;
				} );

list.find( ".add-otc-connection" ).on( "click", function() {
				var siteIndex = $( this ).data( "site" );
				var siteName = siteNames[ siteIndex ];
				var siteData = sites[ siteName ];
				OSApp.Sites.showAddOTCConnection( siteName, siteData );
					return false;
				} );

				list.find( ".ssl-cert-btn" ).on( "click", function() {
					var ip = $( this ).data( "ip" );
					if ( OSApp.SSL && typeof OSApp.SSL.showCertDialog === "function" ) {
						OSApp.SSL.showCertDialog( ip );
					} else {
						OSApp.Errors.showError( OSApp.Language._( "Connection timed-out. Please try again." ) );
					}
					return false;
				} );

				page.find( ".ui-content" ).html( list.enhanceWithin() );

				// Appearance/theme switch is otherwise only reachable from the side panel of a
				// connected controller; offer it here as well so the look can be changed any time.
				var themeBtn = $( "<p class='center site-theme-switch'><a href='#' class='ui-btn ui-btn-inline ui-mini ui-btn-icon-left ui-icon-gear'>" +
					OSApp.Language._( "Theme" ) + "</a></p>" );
				themeBtn.find( "a" ).on( "click", function() {
					OSApp.UIDom.showThemeSelector( $( this ) );
					return false;
				} );
				page.find( ".ui-content" ).append( themeBtn );
			}

			if ( typeof data.cloudToken === "string" ) {
				page.find( ".ui-content" ).prepend( OSApp.Network.addSyncStatus( data.cloudToken ) );

			}
		} );
	}

	function begin() {
		header = OSApp.UIDom.changeHeader( {
			title: OSApp.Language._( "Manage Sites" ),
			animate: OSApp.currentSession.isControllerConnected() ? true : false,
			suppressAndroidMenuBtn: true,
			leftBtn: {
				icon: "lock",
				text: "",
				class: "site-login-btn",
				on: function() {
					OSApp.Network.requestCloudAuth();
				}
			},
			rightBtn: {
				icon: "plus",
				text: "",
				on: function() {
					if ( typeof OSApp.currentDevice.deviceIp === "undefined" ) {
						OSApp.Sites.showAddNew();
					} else {
						popup.popup( "open" ).popup( "reposition", {
							positionTo: header.eq( 2 )
						} );
					}
				}
			}
		} );

		$( "#header .header-menu-btn" ).remove();
		$( "#header .site-login-btn" ).show();

		updateContent();

		$.mobile.pageContainer.append( popup );

		popup.popup( {
			history: false,
			positionTo: header.eq( 2 )
		} ).enhanceWithin();

		$( "#site-control" ).remove();
		$.mobile.pageContainer.append( page );
	}

	return begin();
};

OSApp.Sites.testSite = function( site, id, callback ) {
	callback = callback || function() {};
	var prefix = site.ssl === "1" ? "https://" : "http://",
		normalizedIp = ( OSApp.Firmware && typeof OSApp.Firmware.normalizeDirectHost === "function" ) ? OSApp.Firmware.normalizeDirectHost( site.os_ip, prefix ) : site.os_ip,
		urlDest = "/jo?pw=" + encodeURIComponent( site.os_pw ),
		url = site.os_token ? OSApp.Utils.otcForwardBase( site.os_token, site.os_otc_server ) + urlDest : prefix + normalizedIp + urlDest,
		// Use native HTTP for direct HTTPS device connections on Cordova devices.
		// WebView XHR cannot verify self-signed certs, but cordova-plugin-advanced-http can.
		useNative = !site.os_token && OSApp.Firmware.canUseNativeHttp( url );

	if ( useNative ) {
		var headers = {};
		if ( typeof site.auth_user !== "undefined" && typeof site.auth_pw !== "undefined" ) {
			headers.Authorization = "Basic " + btoa( site.auth_user + ":" + site.auth_pw );
		}
		OSApp.Firmware.nativeHttpRequest( {
			url: url,
			type: "GET",
			dataType: "json",
			headers: headers
		} ).then(
			function(data) { callback( id, true, data ); },
			function() { callback( id, false ); }
		);
	} else {
		$.ajax( {
			url: url,
			type: "GET",
			dataType: "json",
			beforeSend: function( xhr ) {
				if ( typeof site.auth_user !== "undefined" && typeof site.auth_pw !== "undefined" ) {
					xhr.setRequestHeader( "Authorization", "Basic " + btoa( site.auth_user + ":" + site.auth_pw ) );
				}
			}
		} ).then(
			function(data) { callback( id, true, data ); },
			function() { callback( id, false ); }
		);
	}
};

// Update the panel list of sites
OSApp.Sites.updateSiteList = function( names, current ) {
	var list = "",
		select = $( "#site-selector" );

	$.each( names, function() {
		list += "<option " + ( this.toString() === current ? "selected " : "" ) + "value='" + OSApp.Utils.htmlEscape( this ) + "'>" + this + "</option>";
	} );

	$( "#info-list" ).find( "li[data-role='list-divider']" ).text( current );

	select.html( list );
	if ( select.parent().parent().hasClass( "ui-select" ) ) {
		select.selectmenu( "refresh" );
	}
};

OSApp.Sites.findLocalSiteName = function( sites, callback ) {
	callback = callback || function() {};
	for ( var site in sites ) {
		if ( Object.prototype.hasOwnProperty.call(sites,  site ) ) {
			if ( OSApp.currentSession.ip.indexOf( sites[ site ].os_ip ) !== -1 ) {
				callback( site );
				return;
			}
		}
	}

	callback( false );
};

// Multi site functions
OSApp.Sites.checkConfigured = function( firstLoad ) {
	OSApp.Storage.get( [ "sites", "current_site", "cloudToken" ], function( data ) {
		var sites = data.sites,
			current = data.current_site,
			names;

		sites = OSApp.Sites.parseSites( sites );

		names = Object.keys( sites );

		if ( OSApp.Sites.isRootPath() ) {
			if ( !names.length ) {
				$.mobile.loading( "hide" );
				if ( data.cloudToken === undefined || data.cloudToken === null ) {
					OSApp.UIDom.changePage( "#start", { transition: "none" } );
				} else {
					OSApp.UIDom.changePage( "#site-control", { transition: "none" } );
				}
				return;
			}

			var showSites = localStorage.getItem("show_sites") === "1";
			var forceSiteControl = ( window.location.hash || "" ).toLowerCase() === "#site-control";
			if ( !showSites && !forceSiteControl && current !== null && ( current in sites ) ) {
				OSApp.Sites.routeToVersion( current, sites[ current ] );
				return;
			}

			// If we are showing the site list, clear the show_sites flag so next load auto-connects
			localStorage.removeItem("show_sites");

			$.mobile.loading( "hide" );
			OSApp.UIDom.changePage( "#site-control", { transition: firstLoad ? "none" : undefined } );
			return;
		}

		if ( !names.length ) {
			if ( firstLoad ) {
				if ( data.cloudToken === undefined || data.cloudToken === null ) {
					OSApp.UIDom.changePage( "#start", {
						transition: "none"
					} );
				} else {
					OSApp.UIDom.changePage( "#site-control", {
						transition: "none"
					} );
				}
			}
			return;
		}

		if ( current === null || !( current in sites ) ) {
			$.mobile.loading( "hide" );
			OSApp.UIDom.changePage( "#site-control", {
				transition: firstLoad ? "none" : undefined
			} );
			return;
		}

		OSApp.Sites.updateSiteList( names, current );

		OSApp.currentSession.currentSite = current;
		OSApp.currentSession.token = sites[ current ].os_token;
		OSApp.currentSession.otcServer = sites[ current ].os_otc_server || OSApp.Utils.DEFAULT_OTC_SERVER;

		OSApp.currentSession.ip = sites[ current ].os_ip;
		OSApp.currentSession.pass = sites[ current ].os_pw;

		if ( typeof sites[ current ].ssl !== "undefined" && sites[ current ].ssl === "1" ) {
			OSApp.currentSession.prefix = "https://";
		} else {
			OSApp.currentSession.prefix = "http://";
		}

		if ( OSApp.Firmware && typeof OSApp.Firmware.normalizeDirectHost === "function" ) {
			OSApp.currentSession.ip = OSApp.Firmware.normalizeDirectHost( OSApp.currentSession.ip, OSApp.currentSession.prefix );
		}

		if ( typeof sites[ current ].auth_user !== "undefined" &&
			typeof sites[ current ].auth_pw !== "undefined" ) {

			OSApp.currentSession.auth = true;
			OSApp.currentSession.authUser = sites[ current ].auth_user;
			OSApp.currentSession.authPass = sites[ current ].auth_pw;
		} else {
			OSApp.currentSession.auth = false;
		}

		if ( sites[ current ].is183 ) {
			OSApp.currentSession.fw183 = true;
		} else {
			OSApp.currentSession.fw183 = false;
		}

		OSApp.Sites.newLoad( firstLoad );
	} );
};

OSApp.Sites.parseSites = function( sites ) {
	if ( sites === undefined || sites === null ) {
		return {};
	}

	// Always resolve to a plain object. A corrupted storage value (e.g. the string
	// "false" written by a failed cloud sync) must not propagate and make the whole
	// app believe there are zero sites.
	try {
		var parsed = JSON.parse( sites );
		return ( parsed && typeof parsed === "object" && !Array.isArray( parsed ) ) ? parsed : {};
	} catch ( err ) {
		void err;
		return {};
	}
};

OSApp.Sites.showSiteSelect = function( list ) {
	$( "#site-select" ).popup( "destroy" ).remove();

	var popup = $(
		"<div data-role='popup' id='site-select' data-theme='a' data-overlay-theme='b'>" +
			"<div data-role='header' data-theme='b'>" +
				"<h1>" + OSApp.Language._( "Select Site" ) + "</h1>" +
			"</div>" +
			"<div class='ui-content'>" +
				"<ul data-role='none' class='ui-listview ui-corner-all ui-shadow'>" +
				"</ul>" +
			"</div>" +
		"</div>" );

	if ( list ) {
		popup.find( "ul" ).html( list );
	}

	popup.one( "popupafterclose", function() {
		$( this ).popup( "destroy" ).remove();
	} ).popup( {
		history: false,
		"positionTo": "window"
	} ).enhanceWithin().popup( "open" );
};

OSApp.Sites.showAddNew = function( autoIP, closeOld, options ) {
	$( "#addnew" ).popup( "destroy" ).remove();

	options = options || {};

	var isAuto = ( autoIP ) ? true : false,
		defaultAddress = isAuto ? autoIP : ( options.address || "" ),
		defaultPassword = options.password || "",
		addressHelp = options.addressHelp || OSApp.Language._( "May be an IP, URL, or OTC Token" ),
		addressPlaceholder = options.addressPlaceholder || "",
		passwordHelp = options.passwordHelp || "",
		helperText = options.helperText || "",
		addnew = $( "<div data-role='popup' id='addnew' data-theme='a' data-overlay-theme='b'>" +
			"<div data-role='header' data-theme='b'>" +
				"<h1>" + OSApp.Language._( "New OpenSprinkler Device" ) + "</h1>" +
			"</div>" +
			"<div class='ui-content' id='addnew-content'>" +
				( helperText ? "<p class='rain-desc'>" + helperText + "</p>" : "" ) +
				"<form method='post' novalidate>" +
					"<label for='os_name'>" + OSApp.Language._( "Device Name:" ) + "</label>" +
					"<p class='smaller'>" +
						OSApp.Language._( "A custom name for this device" ) +
					"</p>" +
					"<input autocorrect='off' spellcheck='false' type='text' name='os_name' " +
						"id='os_name' placeholder='" + OSApp.Language._( "Home" ) + "'>" +
					( isAuto ? "" :
						"<label class='url-field' for='os_url'>" + OSApp.Language._( "Device Address:" ) + "</label>" +
					"<p class='smaller'>" +
						addressHelp +
					"</p>" ) +
						"<input data-wrapper-class='url-field' " + ( isAuto ? "data-role='none' style='display:none' " : "" ) +
							"autocomplete='off' autocorrect='off' autocapitalize='off' " +
							"spellcheck='false' type='text' inputmode='url' pattern='' name='os_url' id='os_url' " +
							"value='" + defaultAddress + "' placeholder='" + addressPlaceholder + "'>" +
					"<label for='os_pw'>" + OSApp.Language._( "Device Password:" ) + "</label>" +
					( passwordHelp ? "<p class='smaller'>" + passwordHelp + "</p>" : "" ) +
					"<input type='password' name='os_pw' id='os_pw' value='" + defaultPassword + "'>" +
					"<label for='save_pw'>" + OSApp.Language._( "Save Password" ) + "</label>" +
					"<input type='checkbox' data-wrapper-class='save_pw' name='save_pw' " +
						"id='save_pw' data-mini='true' checked='checked'>" +
					( isAuto ? "" :
						"<div data-theme='a' data-mini='true' data-role='collapsible' class='advanced-options'>" +
							"<h4>" + OSApp.Language._( "Advanced" ) + "</h4>" +
							"<fieldset data-role='controlgroup' data-type='horizontal' " +
								"data-mini='true' class='center'>" +
							"<input type='checkbox' name='os_usessl' id='os_usessl'>" +
							"<label for='os_usessl'>" + OSApp.Language._( "Use SSL" ) + "</label>" +
							"<input type='checkbox' name='os_useauth' id='os_useauth'>" +
							"<label for='os_useauth'>" + OSApp.Language._( "Use Auth" ) + "</label>" +
							"</fieldset>" +
							"<label class='otc-field' for='os_otc_server'>" + OSApp.Language._( "OTC Server" ) + "</label>" +
							"<p class='smaller otc-field'>" + OSApp.Language._( "Only used with an OTC token. Leave default for OpenThings Cloud." ) + "</p>" +
							"<div class='otc-field'>" + OSApp.Utils.buildOtcServerSelectHtml("os_otc_server", null, null) + "</div>" +
						"</div>" ) +
					"<input type='submit' data-theme='b' value='" + OSApp.Language._( "Submit" ) + "'>" +
				"</form>" +
			"</div>" +
		"</div>" );

	addnew.data( "setupOptions", options );

	var bindAddNewOtcSelect = function() {
		var sel = addnew.find("#os_otc_server");
		var applySel = function() {
			var opt = sel.find("option:selected");
			if (opt.val() === "edit_list") {
				OSApp.Utils.showOtcServerManager(function() {
					var prevVal = sel.val();
					sel.html( $(OSApp.Utils.buildOtcServerSelectHtml("dummy", null, null)).html() );
					if (prevVal && prevVal !== "edit_list") {
						sel.val(prevVal);
					}
					try { sel.selectmenu("refresh", true); } catch(err) { void err; }
					applySel();
				});
				return;
			}
		};
		sel.on("change", function() { applySel(); });
		applySel();
	};
	bindAddNewOtcSelect();

	addnew.find( "form" ).on( "submit", function() {
		OSApp.Sites.submitNewSite();
		return false;
	} );

	addnew.one( "popupafterclose", function() {
		$( this ).popup( "destroy" ).remove();
	} ).popup( {
		history: false,
		"positionTo": "window"
	} ).enhanceWithin();

	if ( closeOld ) {
		$( ".ui-popup-active" ).children().first().one( "popupafterclose", function() {
			addnew.popup( "open" );
		} ).popup( "close" );
	} else {
		addnew.popup( "open" );
	}

	OSApp.UIDom.fixInputClick( addnew );

	addnew.find( ".ui-collapsible-heading-toggle" ).on( "click", function() {
		var open = $( this ).parents( ".ui-collapsible" ).hasClass( "ui-collapsible-collapsed" ),
			page = $( ".ui-page-active" ),
			height = parseInt( page.css( "min-height" ) );

		if ( open ) {
			page.css( "min-height", ( height + 65 ) + "px" );
		} else {
			page.css( "min-height", ( height - 65 ) + "px" );
		}

		addnew.popup( "reposition", { positionTo:"window" } );
	} );

	return false;
};

// Add a new site
// FIXME: rename this
OSApp.Sites.submitNewSite = function( ssl, useAuth ) {
	document.activeElement.blur();
	$.mobile.loading( "show" );

       var input = $( "#os_url" ).val().trim(),
			   connectionType = OSApp.Utils.isOtcTokenFormat( input ) ? "token" : "direct",
			   rawUrl = connectionType === "direct" ? input : null,
               token = connectionType === "token" ? input : null,
               ip, parsedUrl,
               urlStr,
               success,
               fail,
               getAuth,
               getAuthInfo,
               showAuth,
               prefix;

       urlStr = rawUrl;
       if ( urlStr && !/^https?:\/\//i.test( urlStr ) ) {
               urlStr = "http://" + urlStr;
       }

       try {
               parsedUrl = new URL( urlStr );
               ip = ( parsedUrl.host + parsedUrl.pathname ).replace( /\/$/, "" ) + parsedUrl.search;
               if ( parsedUrl.protocol === "https:" ) {
                       ssl = true;
               }
               if ( parsedUrl.username || parsedUrl.password ) {
                       $( "#os_useauth" ).prop( "checked", true );
                       $( "#os_auth_user" ).val( parsedUrl.username );
                       $( "#os_auth_pw" ).val( parsedUrl.password );
                       useAuth = true;
               }
       } catch ( e ) {
               console.error("Error parsing URL:", e);
               ip = $.mobile.path.parseUrl( urlStr ).hrefNoHash.replace( /https?:\/\//, "" );
       }

       success = function( data, sites ) {
			$.mobile.loading( "hide" );
			var is183;

			if ( ( typeof data === "string" && data.match( /var (en|sd)\s*=/ ) ) || ( typeof data.fwv === "number" && data.fwv === 203 ) ) {
				is183 = true;
			}

			if ( data.fwv !== undefined || is183 === true ) {
				var name = $( "#os_name" ).val(),
					pw = $( "#os_pw" ).val(),
					savePW = $( "#save_pw" ).is( ":checked" );

				if ( name === "" ) {
					name = "Site " + ( Object.keys( sites ).length + 1 );
				}

				sites[ name ] = {};
				sites[ name ].os_token = OSApp.currentSession.token = token;
				sites[ name ].os_ip = OSApp.currentSession.ip = ip;

				if ( token ) {
					if ( otcServerInput && otcServerInput !== OSApp.Utils.DEFAULT_OTC_SERVER ) {
						sites[ name ].os_otc_server = otcServerInput;
					}
					if ( !isNaN( otcPortInput ) && otcPortInput !== OSApp.Utils.DEFAULT_OTC_PORT ) {
						sites[ name ].os_otc_port = otcPortInput;
					}
					OSApp.currentSession.otcServer = sites[ name ].os_otc_server || OSApp.Utils.DEFAULT_OTC_SERVER;
				}

				if ( typeof data.fwv === "number" && data.fwv >= 213 ) {
					if ( typeof data.wl === "number" ) {
						pw = md5( pw );
					}
				}

				sites[ name ].os_pw = savePW ? pw : "";
				OSApp.currentSession.pass = pw;

				if ( ssl ) {
					sites[ name ].ssl = "1";
					OSApp.currentSession.prefix = "https://";
				} else {
					OSApp.currentSession.prefix = "http://";
				}

				if ( useAuth ) {
					sites[ name ].auth_user = $( "#os_auth_user" ).val();
					sites[ name ].auth_pw = $( "#os_auth_pw" ).val();
					OSApp.currentSession.auth = true;
					OSApp.currentSession.authUser = sites[ name ].auth_user;
					OSApp.currentSession.authPass = sites[ name ].auth_pw;
				} else {
					OSApp.currentSession.auth = false;
				}

				if ( is183 === true ) {
					sites[ name ].is183 = "1";
					OSApp.currentSession.fw183 = true;
				}

                               $( "#os_name,#os_url,#os_pw,#os_auth_user,#os_auth_pw,#os_token" ).val( "" );
				OSApp.Storage.set( {
					"sites": JSON.stringify( sites ),
					"current_site": name
				}, function() {
					if ( OSApp.Welcome && typeof OSApp.Welcome.markSetupWizardSeen === "function" ) {
						OSApp.Welcome.markSetupWizardSeen();
					}
					OSApp.Network.cloudSaveSites();
					OSApp.Sites.updateSiteList( Object.keys( sites ), name );
					if ( OSApp.Sites.isRootPath() ) {
						OSApp.Sites.routeToVersion( name, sites[ name ] );
					} else {
						OSApp.Sites.newLoad();
					}
				} );
			} else {
				OSApp.Errors.showError( OSApp.Language._( "Check IP/URL/Port and try again." ) );
			}
		},
		fail = function( x ) {
			if ( !useAuth && x.status === 401 ) {
				getAuth();
				return;
			}
			if ( ssl ) {
				$.mobile.loading( "hide" );
				if ( x.status === 0 ) {
					// Status 0 with HTTPS typically means a certificate rejection
					if ( OSApp.SSL && typeof OSApp.SSL.showCertDialog === "function" ) {
						OSApp.SSL.showCertDialog( ip, function( ready ) {
							if ( !ready ) { return; }
							if ( !window.cordova ) {
								// Browser: the user accepted the certificate in another tab — run the HTTPS attempt again.
								OSApp.Sites.submitNewSite( true, useAuth );
								return;
							}
							// Certificate trusted — retry via native HTTP (cordova-plugin-advanced-http)
							$.mobile.loading( "show" );
							OSApp.Firmware.nativeHttpRequest( {
								url: prefix + ip + urlDest,
								type: "GET",
								dataType: "json",
								timeout: 10000
							} ).then( function( reply ) {
								OSApp.Storage.get( "sites", function( storageData ) {
									var sites = OSApp.Sites.parseSites( storageData.sites );
									success( reply, sites );
								} );
							}, function() {
								$.mobile.loading( "hide" );
								OSApp.Errors.showError( OSApp.Language._( "Check IP/URL/Port and try again." ) );
							} );
						} );
					} else {
						OSApp.Errors.showError( OSApp.Language._( "Check IP/URL/Port and try again." ) );
					}
				} else {
					OSApp.Errors.showError( OSApp.Language._( "Check IP/URL/Port and try again." ) );
				}
			} else {
				OSApp.Sites.submitNewSite( true );
			}
		},
		getAuth = function() {
			if ( $( "#addnew-auth" ).length ) {
				OSApp.Sites.submitNewSite( ssl, true );
			} else {
				showAuth();
			}
		},
		getAuthInfo = function() {
			return btoa( $( "#os_auth_user" ).val() + ":" + $( "#os_auth_pw" ).val() );
		},
		showAuth = function() {
			$.mobile.loading( "hide" );
			var html = $( "<div class='ui-content' id='addnew-auth'>" +
					"<form method='post' novalidate>" +
						"<p class='center smaller'>" + OSApp.Language._( "Authorization Required" ) + "</p>" +
						"<label for='os_auth_user'>" + OSApp.Language._( "Username:" ) + "</label>" +
						"<input autocomplete='off' autocorrect='off' autocapitalize='off' " +
							"spellcheck='false' type='text' " +
							"name='os_auth_user' id='os_auth_user'>" +
						"<label for='os_auth_pw'>" + OSApp.Language._( "Password:" ) + "</label>" +
						"<input type='password' name='os_auth_pw' id='os_auth_pw'>" +
						"<input type='submit' value='" + OSApp.Language._( "Submit" ) + "'>" +
					"</form>" +
				"</div>" ).enhanceWithin();

			html.on( "submit", "form", function() {
				OSApp.Sites.submitNewSite( ssl, true );
				return false;
			} );

			$( "#addnew-content" ).hide();
			$( "#addnew" ).append( html ).popup( "reposition", { positionTo:"window" } );
		},
		prefix;

	if ( !ip && !token ) {
		OSApp.Errors.showError( OSApp.Language._( "An IP address, URL, or token is required to continue." ) );
		return;
	}

	if ( token && token.length < 32 ) {
		OSApp.Errors.showError( OSApp.Language._( "OpenThings Token must be 32 characters long." ) );
		return;
	}

	if ( useAuth !== true && $( "#os_useauth" ).is( ":checked" ) ) {
		getAuth();
		return;
	}

	if ( $( "#os_usessl" ).is( ":checked" ) === true ) {
		ssl = true;
	}

	// An https-hosted app can never reach a plain-http controller (mixed content),
	// so skip the doomed http attempt and go straight to https.
	if ( !ssl && !token && OSApp.Utils.isMixedContentBlocked( { os_ip: ip } ) ) {
		ssl = true;
	}

	if ( ssl ) {
		prefix = "https://";
	} else {
		prefix = "http://";
	}

	if ( useAuth ) {
		$( "#addnew-auth" ).hide();
		$( "#addnew-content" ).show();
		$( "#addnew" ).popup( "reposition", { positionTo:"window" } );
	}

	var otcServerInput = "", otcPortInput = NaN;
	if ( token ) {
		var selOptNew = $( "#os_otc_server option:selected" );
		otcServerInput = String( selOptNew.data( "server" ) );
		otcPortInput = OSApp.Utils.deriveOtcPort( otcServerInput );
	}

	var normalizedIp = ( OSApp.Firmware && typeof OSApp.Firmware.normalizeDirectHost === "function" ) ? OSApp.Firmware.normalizeDirectHost( ip, prefix ) : ip,
		urlDest = "/jo?pw=" + md5( $( "#os_pw" ).val() ),
		url = token ? OSApp.Utils.otcForwardBase( token, otcServerInput ) + urlDest : prefix + normalizedIp + urlDest;

	//Submit form data to the server
	$.ajax( {
		url: url,
		type: "GET",
		dataType: "json",
		timeout: 10000,
		global: false,
		beforeSend: function( xhr ) {
			if ( !token && useAuth ) {
				xhr.setRequestHeader(
					"Authorization",
					"Basic " + getAuthInfo()
				);
			}
		},
		error: function( x ) {
			if ( !useAuth && x.status === 401 ) {
				getAuth();
				return;
			}
			$.ajax( {
				// Bare "/forward/v1/<token>" (no device path) is rejected by the
				// forward server ("bad forward url"); always request the root path.
				url: token ? OSApp.Utils.otcForwardBase( token, otcServerInput ) + "/" : prefix + ip,
				type: "GET",
				dataType: "text",
				timeout: 10000,
				global: false,
				cache: true,
				beforeSend: function( xhr ) {
					if ( !token && useAuth ) {
						xhr.setRequestHeader(
							"Authorization",
							"Basic " + getAuthInfo()
						);
					}
				},
				success: function( reply ) {
					OSApp.Storage.get( "sites", function( data ) {
						var sites = OSApp.Sites.parseSites( data.sites );
						success( reply, sites );
					} );
				},
				error: fail
			} );
		},
		success: function( reply ) {
			OSApp.Storage.get( "sites", function( data ) {
				var sites = OSApp.Sites.parseSites( data.sites );
				success( reply, sites );
			} );
		}
	} );
};

// Gather new controller information and load home page

// Cached lookup of a stored site definition by name (synchronous storage mirror).
OSApp.Sites.getCurrentSiteData = function( name ) {
	try {
		var sites = JSON.parse( OSApp.Storage.getItemSync( "sites" ) || "{}" );
		return sites[ name ] || null;
	} catch ( err ) {
		void err;
		return null;
	}
};

// Explain why an https-hosted app cannot talk to a plain-http controller and
// offer the two working alternatives instead of a generic timeout.
OSApp.Sites.showMixedContentHelp = function( name ) {
	var host = "";
	var siteData = OSApp.Sites.getCurrentSiteData( name );
	if ( siteData ) {
		host = String( siteData.os_ip || "" ).replace( /^https?:\/\//i, "" );
	}

	var popup = $(
		"<div data-role='popup' class='ui-content' data-theme='a' style='max-width:32em'>" +
			"<h3>" + OSApp.Language._( "Connection blocked by the browser" ) + "</h3>" +
			"<p>" + OSApp.Language._( "This page is loaded over HTTPS, but the controller is addressed over plain HTTP. Browsers block such mixed connections, so the device can never answer." ) + "</p>" +
			( host ? "<a href='http://" + OSApp.Utils.htmlEscape( host ) + "/' data-role='button' data-theme='b' class='mixed-content-goto'>" +
				OSApp.Language._( "Open the user interface directly from the controller" ) + "</a>" : "" ) +
			"<p>" + OSApp.Language._( "Other options:" ) + "</p>" +
			"<ul>" +
				"<li>" + OSApp.Language._( "Enable 'Use SSL' for this site and trust the device certificate once." ) + "</li>" +
				"<li>" + OSApp.Language._( "Add an OTC connection so the device is reached through the cloud." ) + "</li>" +
			"</ul>" +
			"<a href='#' data-role='button' class='mixed-content-close'>" + OSApp.Language._( "OK" ) + "</a>" +
		"</div>"
	);

	var openPopup = function() {
		popup.one( "popupafterclose", function() { popup.remove(); } );
		popup.find( ".mixed-content-close" ).on( "click", function() {
			popup.popup( "close" );
			return false;
		} );
		OSApp.UIDom.openPopup( popup );
	};

	if ( $( ".ui-page-active" ).attr( "id" ) === "site-control" ) {
		openPopup();
	} else {
		$.mobile.document.one( "pageshow", openPopup );
		OSApp.UIDom.changePage( "#site-control", { transition: "none" } );
	}
};

// Remember which sites are an OpenSprinkler Pro (ESP32-C5) so the connect screen can show the
// Pro logo before /jo has answered. Kept apart from "sites" so it is not synced to the cloud.
OSApp.Sites.isProSite = function( name ) {
	try {
		return !!JSON.parse( localStorage.getItem( "pro_sites" ) || "{}" )[ name ];
	} catch {
		return false;
	}
};

OSApp.Sites.rememberProSite = function( name, isPro ) {
	try {
		var proSites = JSON.parse( localStorage.getItem( "pro_sites" ) || "{}" );
		if ( !!proSites[ name ] === isPro ) {
			return;
		}
		if ( isPro ) {
			proSites[ name ] = 1;
		} else {
			delete proSites[ name ];
		}
		localStorage.setItem( "pro_sites", JSON.stringify( proSites ) );
	} catch {

		// Storage blocked (private mode): the connect screen just shows the default logo
	}
};

OSApp.Sites.newLoad = function( firstLoad ) {
	var connection = OSApp.Sites._connection = { cancelled: false };

	// Get the current site name from the session (not from selector which may not be updated yet)
	var name = OSApp.currentSession.currentSite || $( "#site-selector" ).val(),
		loading = "<div class='logo" + ( OSApp.Sites.isProSite( name ) ? " logo-pro" : "" ) + "'></div>" +
			"<h1 style='padding-top:5px'>" + OSApp.Language._( "Connecting to" ) + " " + name + "</h1>" +
			"<p class='cancel tight center inline-icon'>" +
				"<span class='btn-no-border ui-btn ui-icon-delete ui-btn-icon-notext'></span>" +
				OSApp.Language._( "Cancel" ) +
			"</p>";

	$.mobile.loading( "show", {
		html: OSApp.currentSession.local ? "<h1>" + OSApp.Language._( "Loading" ) + "</h1>" : loading,
		textVisible: true,
		theme: "b"
	} );

	$( ".ui-loader" ).css( {
		"box-shadow": "none",
		"margin-top": "-4em"
	} ).find( ".cancel" ).one( "click", function() {
		connection.cancelled = true;
		$.ajaxq.abort( "default" );
		OSApp.UIDom.changePage( "#site-control", {
			transition: "none"
		} );
	} );

	//Empty object which will store device data
	OSApp.currentSession.controller = {};

	//Empty notifications
	OSApp.Notifications.clearNotifications();

	//Empty timers object
	OSApp.uiState.timers = {};

	//Clear device-specific sensor/analog caches
	if ( OSApp.Analog && OSApp.Analog.clearDeviceCache ) {
		OSApp.Analog.clearDeviceCache();
	}
	if ( OSApp.ESP32Mode && OSApp.ESP32Mode.clearRadioInfo ) {
		OSApp.ESP32Mode.clearRadioInfo();
	}

	//Forget shared reads: an aborted queue never settles the requests waiting in it
	OSApp.Firmware._sharedReads = {};
	OSApp.Sites._specialAt = 0;

	//Clear the current queued AJAX requests (used for previous OSApp.currentSession.controller connection)
	$.ajaxq.abort( "default" );

	// An https-hosted app cannot reach a plain-http controller: the browser blocks
	// every request as mixed content, each one fails instantly and the connect
	// chain only surfaces as "Connection timed-out" 15 s later. Say what is wrong
	// and how to fix it instead of waiting for the watchdog.
	if ( OSApp.Utils.isMixedContentBlocked( OSApp.Sites.getCurrentSiteData ? OSApp.Sites.getCurrentSiteData( name ) : null ) ) {
		$.mobile.loading( "hide" );
		OSApp.Sites.showMixedContentHelp( name );
		return;
	}

	var didFinishConnect = false,
		connectWatchdog = setTimeout( function() {
			if ( didFinishConnect ) {
				return;
			}

			didFinishConnect = true;
			connection.cancelled = true;
			$.ajaxq.abort( "default" );
			OSApp.currentSession.controller = {};
			$.mobile.loading( "hide" );

			if ( $( ".ui-page-active" ).attr( "id" ) !== "site-control" ) {
				OSApp.UIDom.changePage( "#site-control", {
					transition: "none"
				} );
			}

			OSApp.Errors.showError( OSApp.Language._( "Connection timed-out. Please try again." ) );
		}, 15000 );

	OSApp.Sites.updateController(
		function() {
			if ( didFinishConnect ) {
				return;
			}
			didFinishConnect = true;
			clearTimeout( connectWatchdog );

			var weatherAdjust = $( ".weatherAdjust" ),
				changePassword = $( ".changePassword" );

			$.mobile.loading( "hide" );
			OSApp.Sites.rememberProSite( name, OSApp.Analog.isESP32() );
			OSApp.Weather.checkURLandUpdateWeather();

			weatherAdjust.css( "display", "" );

			// Hide change password feature for unsupported devices
			changePassword.css( "display", "" );

			// Show site name instead of default Information bar
			if ( !OSApp.currentSession.local ) {
				$( "#info-list" ).find( "li[data-role='list-divider']" ).text( name );
				document.title = "OpenSprinkler - " + name;
			} else {
				$( "#info-list" ).find( "li[data-role='list-divider']" ).text( OSApp.Language._( "Information" ) );
			}

			// Check for OTA firmware updates (weekly, via device /uc endpoint)
			OSApp.Firmware.initOTACheck();

			// Check for unused expansion boards
			OSApp.Firmware.detectUnusedExpansionBoards();

			// Check if password is plain text (older method) and hash the password, if needed
			if ( OSApp.currentSession.controller.options.hwv !== 255 ) {
				OSApp.Sites.fixPasswordHash( name );
			}

			// Check if the OpenSprinkler can be accessed from the public IP
			if ( !OSApp.currentSession.local && typeof OSApp.currentSession.controller?.settings?.eip === "number" ) {
				OSApp.Network.checkPublicAccess( OSApp.currentSession.controller.settings.eip );
			}

			// Check if a cloud token is available and if so show logout button otherwise show login
			OSApp.UIDom.updateLoginButtons();

			if ( OSApp.Firmware.isOSPi() ) {

				// Show notification of unified firmware availability
				OSApp.Firmware.showUnifiedFirmwareNotification();
			}

			if ( OSApp.currentSession.controller.options.firstRun ) {
				OSApp.Sites.showGuidedSetup();
			} else {
				// Remove the old sprinklers page so it gets fully rebuilt
				// with new site data (the route handler in ui-dom.js only
				// calls Dashboard.displayPage when #sprinklers doesn't exist)
				$( "#sprinklers" ).remove();

				// Honor a deep-linked hash (e.g. #analogsensorconfig) on the initial
				// page load / browser refresh via goHome's whitelist; other reconnects
				// (firstLoad not set) fall through directly to #sprinklers.
				// goStart() settles which page is the start page for the selected
				// main functions (station list, one function or the overview) and
				// then calls goHome().
				OSApp.MainFunctions.goStart( firstLoad === true );
			}

			// Behind the requests that settle the start page: requests run one by one
			if ( OSApp.Analog.checkAnalogSensorAvail() ) {
				OSApp.Analog.updateAnalogSensor();
				OSApp.Analog.updateProgramAdjustments();
				OSApp.Analog.updateMonitors();
			}
		},
		function( error ) {
			if ( didFinishConnect ) {
				return;
			}
			didFinishConnect = true;
			clearTimeout( connectWatchdog );

			$.ajaxq.abort( "default" );
			OSApp.currentSession.controller = {};

			$.mobile.loading( "hide" );

			var fail = function() {
				if ( !OSApp.currentSession.local ) {
					if ( $( ".ui-page-active" ).attr( "id" ) === "site-control" ) {
						showFail();
					} else {
						$.mobile.document.one( "pageshow", showFail );
						OSApp.UIDom.changePage( "#site-control", {
							transition: "none"
						} );
					}
				} else {
					OSApp.Storage.remove( [ "sites" ], function() {
						window.location.reload();
					} );
				}
			},
			showFail = function() {
				if ( OSApp.Utils.isMixedContentBlocked( OSApp.Sites.getCurrentSiteData ? OSApp.Sites.getCurrentSiteData( name ) : null ) ) {
					OSApp.Sites.showMixedContentHelp( name );
					return;
				}
				OSApp.Errors.showError( OSApp.Language._( "Unable to connect to" ) + " " + name, 3500 );
			};

			if ( typeof error === "object" && error.status === 401 ) {
				$( ".ui-popup-active" ).find( "[data-role='popup']" ).popup( "close" );

				OSApp.Network.changePassword( {
					fixIncorrect: true,
					name: name,
					callback: OSApp.Sites.newLoad,
					cancel: fail
				} );
			} else {
				fail();
			}
		}
	);
};

// The connection attempt under way; a new one replaces it
OSApp.Sites._connection = { cancelled: false };

// When the special station data (/je) was read last, 0: read it again
OSApp.Sites._specialAt = 0;
OSApp.Sites.SPECIAL_MAX_AGE = 60000;

// Does a /ja reply carry everything a controller needs? A wrong password gives
// {"result":2}, a damaged reply arrives as text.
OSApp.Sites.isCompleteController = function( data ) {
	return !!( data && typeof data === "object" && data.settings && data.programs && data.programs.pd &&
		data.options && typeof data.options.fwv !== "undefined" && data.stations && data.stations.snames &&
		data.status && Array.isArray( data.status.sn ) );
};

// Update controller information
OSApp.Sites.updateController = function( callback, fail ) {
	callback = callback || function() {};
	fail = fail || function() {};
	var loadControllerLegacy = function() {
		return $.when(
			OSApp.Sites.updateControllerPrograms(),
			OSApp.Sites.updateControllerStations(),
			OSApp.Sites.updateControllerOptions(),
			OSApp.Sites.updateControllerStatus(),
			OSApp.Sites.updateControllerSettings()
		).then( function() {
			// Expanded Sensor API (/jsn, /jsd): optional, a 404 or error simply
			// leaves the sensor pages disabled.
			if ( !OSApp.Supported.legacySensorEndpoints( OSApp.currentSession.controller ) ) {
				return;
			}
			var optional = function( request, clear ) {
				var d = $.Deferred();
				request.then( function( data ) { d.resolve( data ); }, function() { clear(); d.resolve( null ); } );
				return d.promise();
			};
			return $.when(
				optional( OSApp.Sites.updateControllerSensors(), function() { delete OSApp.currentSession.controller.sensors; } ),
				optional( OSApp.Sites.updateControllerSensorDescription(), function() { OSApp.currentSession.controller.sensor_desc = null; } )
			);
		} );
	};
	var finish = function() {
		// The periodic status poll (ui-dom.js) holds a re-entrancy guard until
		// this callback runs. Any exception thrown while re-rendering (a card
		// renderer, the status bar, the radio prefetch) must not swallow the
		// callback, otherwise the guard stays set and the UI never refreshes
		// again until the page is left ("status does not update").
		try {
			$( "html" ).trigger( "datarefresh" );
			OSApp.Status.checkStatus();
			if ( OSApp.ESP32Mode && OSApp.ESP32Mode.prefetchRadioInfo ) {
				OSApp.ESP32Mode.prefetchRadioInfo();
			}
		} catch ( e ) {
			if ( window.console && console.error ) {
				console.error( "updateController: refresh handler threw", e );
			}
		} finally {
			callback();
		}
	};

	var connected = OSApp.currentSession.isControllerConnected(),
		connection = OSApp.Sites._connection,
		wasCancelled = connection.cancelled;

	// One /ja request replaces /jp, /jn, /jo, /js, /jc and /jsn, for the first
	// connection as well. Whatever is wrong with the reply (old firmware, wrong
	// password, damaged JSON), the separate requests below sort it out.
	if ( OSApp.currentSession.fw183 !== true ) {
		OSApp.Firmware.sendToOS( "/ja?pw=", "json", connected ? undefined : { noRetry: true } ).then( function( data ) {

			// Cancelled, timed out or another site by now
			if ( !connected && ( connection !== OSApp.Sites._connection || ( connection.cancelled && !wasCancelled ) ) ) {
				return;
			}
			if ( !OSApp.Sites.isCompleteController( data ) ) {
				loadControllerLegacy().then( finish, fail );
				return;
			}
			if ( !connected ) {
				OSApp.Sites.applyControllerSettings( data.settings );
			}

			// The /ja call does not contain special station data, so let's cache it.
			// The sensor description schema (/jsd) and the program adjustment
			// cache (/jpa) are fetched separately as well and must survive the refresh.
			var special = OSApp.currentSession.controller.special,
				sensorDesc = OSApp.currentSession.controller.sensor_desc,
				jpaData = OSApp.currentSession.controller.jpaData,
				jpaMaxRuntime = OSApp.currentSession.controller.jpaMaxRuntime;

			OSApp.currentSession.controller = data;

			// Restore the station cache to the object
			OSApp.currentSession.controller.special = special;
			if ( typeof sensorDesc !== "undefined" ) {
				OSApp.currentSession.controller.sensor_desc = sensorDesc;
			}
			if ( typeof jpaData !== "undefined" ) {
				OSApp.currentSession.controller.jpaData = jpaData;
			}
			if ( typeof jpaMaxRuntime !== "undefined" ) {
				OSApp.currentSession.controller.jpaMaxRuntime = jpaMaxRuntime;
			}
			if ( !OSApp.Supported.officialSensorAPIAllowed( OSApp.currentSession.controller ) ) {
				delete OSApp.currentSession.controller.sensors;
				delete OSApp.currentSession.controller.sensor_desc;
			}
			// Reconcile shared UI prefs (24h clock, AI assistant, hidden stations,
			// ...) with the device store on every full load, not only on the
			// /jo-only path in updateController: the controller-served page and
			// a fresh/private browser otherwise never pick up the device values.
			if ( OSApp.DeviceConfig && OSApp.DeviceConfig.syncAppSettings ) {
				OSApp.DeviceConfig.syncAppSettings();
			}

			// Fix the station status array
			OSApp.currentSession.controller.zigbeeStationStatus = OSApp.currentSession.controller.status.zst || [];
			OSApp.currentSession.controller.status = OSApp.currentSession.controller.status.sn;

			var hasSpecial = false;
			if ( data.stations && data.stations.stn_spe ) {
				for ( var i = 0; i < data.stations.stn_spe.length; i++ ) {
					if ( data.stations.stn_spe[ i ] > 0 ) {
						hasSpecial = true;
						break;
					}
				}
			}

			// /ja includes the live sensor data ("sensors"), but the firmware keeps
			// the larger sensor-description schema on /jsd. Prime it once so unit
			// labels and the sensor editor are ready; a missing endpoint disables
			// the sensor pages instead of failing the refresh. Nothing waits for it.
			var primeSensorDesc = function() {
				var controller = OSApp.currentSession.controller;

				if ( Array.isArray( controller.sensors?.sn ) && typeof controller.sensor_desc === "undefined" ) {
					OSApp.Sites.updateControllerSensorDescription().then( null, function() {
						OSApp.currentSession.controller.sensor_desc = null;
					} );
				}
			};

			// The special station data changes only when a station is edited: read it
			// again after an edit here, when the set of special stations changes, and
			// once a minute for edits made elsewhere.
			var specialKey = hasSpecial ? data.stations.stn_spe.join() : "",
				done = function() {
					finish();
					primeSensorDesc();
				};

			if ( !hasSpecial ) {
				OSApp.currentSession.controller.special = {};
				done();
			} else if ( special && OSApp.Sites._specialKey === specialKey &&
				Date.now() - OSApp.Sites._specialAt < OSApp.Sites.SPECIAL_MAX_AGE ) {
				done();
			} else {
				OSApp.Sites._specialKey = specialKey;
				OSApp.Sites._specialAt = Date.now();
				OSApp.Sites.updateControllerStationSpecial().always( done );
			}
		}, function( error ) {
			if ( error && error.status === 401 ) {
				fail( error );
				return;
			}

			// Some firmwares may temporarily return malformed /ja data. Fall back
			// to split endpoint loading instead of dropping the whole connection.
			loadControllerLegacy().then( finish, fail );
		} );
	} else {
		loadControllerLegacy().then( finish, fail );
	}
};

// Expanded Sensor API: current sensor list and readings (/jsn)
OSApp.Sites.updateControllerSensors = function( callback ) {
	callback = callback || function() {};
	if ( OSApp.currentSession.fw183 === true || !OSApp.Supported.officialSensorAPIAllowed( OSApp.currentSession.controller ) ) {
		delete OSApp.currentSession.controller.sensors;
		callback();
		return $.Deferred().resolve( null ).promise();
	}
	return OSApp.Firmware.sendToOS( "/jsn?pw=", "json" ).then( function( sensors ) {
		if ( !sensors || !Array.isArray( sensors.sn ) ) {
			return $.Deferred().reject( sensors ).promise();
		}
		OSApp.currentSession.controller.sensors = sensors;
		callback();
		return sensors;
	} );
};

// Expanded Sensor API: sensor type / unit / argument descriptions (/jsd)
OSApp.Sites.updateControllerSensorDescription = function( callback ) {
	callback = callback || function() {};
	if ( OSApp.currentSession.fw183 === true || !OSApp.Supported.officialSensorAPIAllowed( OSApp.currentSession.controller ) ) {
		OSApp.currentSession.controller.sensor_desc = null;
		callback();
		return $.Deferred().resolve( null ).promise();
	}
	return OSApp.Firmware.sendToOS( "/jsd?pw=", "json" ).then( function( desc ) {
		if ( !desc || !Array.isArray( desc.sensors ) ) {
			return $.Deferred().reject( desc ).promise();
		}
		OSApp.currentSession.controller.sensor_desc = OSApp.Sensors.normalizeJsd( desc );
		callback();
		return desc;
	} );
};

OSApp.Sites.updateControllerPrograms = function( callback ) {
	callback = callback || function() {};

	if ( OSApp.currentSession.fw183 === true ) {

		// If the controller is using firmware 1.8.3, then parse the script tag for variables
		return OSApp.Firmware.sendToOS( "/gp?d=0" ).done( function( programs ) {
			var vars = programs.match( /(nprogs|nboards|mnp)=[\w|\d|."]+/g ),
				progs = /pd=\[\];(.*);/.exec( programs ),
				newdata = {}, tmp, prog;

			for ( var i = 0; i < vars.length; i++ ) {
				if ( vars[ i ] === "" ) {
					continue;
				}
				tmp = vars[ i ].split( "=" );
				newdata[ tmp[ 0 ] ] = parseInt( tmp[ 1 ] );
			}

			newdata.pd = [];
			if ( progs !== null ) {
				progs = progs[ 1 ].split( ";" );
				for ( i = 0; i < progs.length; i++ ) {
					prog = progs[ i ].split( "=" );
					prog = prog[ 1 ].replace( "[", "" );
					prog = prog.replace( "]", "" );
					newdata.pd[ i ] = OSApp.Utils.parseIntArray( prog.split( "," ) );
				}
			}

			OSApp.currentSession.controller.programs = newdata;
			callback();
		} );
	} else {
		return OSApp.Firmware.sendToOS( "/jp?pw=", "json" ).done( function( programs ) {
			OSApp.currentSession.controller.programs = programs;
			callback();
		} );
	}
};

OSApp.Sites.updateControllerStations = function( callback ) {
	callback = callback || function() {};
	var buildFallbackStations = function() {
		var options = OSApp.currentSession.controller.options || {},
			boardCount = ( typeof options.ext === "number" && options.ext >= 0 ) ? ( options.ext + 1 ) : 1,
			stationCount = boardCount * 8,
			i,
			snames = [],
			stnGrp = [],
			stnFas = [],
			stnFavg = [];

		for ( i = 0; i < stationCount; i++ ) {
			snames.push( "S" + ( i + 1 ) );
			stnGrp.push( 0 );
			stnFas.push( 0 );
			stnFavg.push( 0 );
		}

		return {
			masop: Array( boardCount ).fill( 255 ),
			masop2: Array( boardCount ).fill( 0 ),
			ignore_rain: Array( boardCount ).fill( 0 ),
			ignore_sn1: Array( boardCount ).fill( 0 ),
			ignore_sn2: Array( boardCount ).fill( 0 ),
			stn_dis: Array( boardCount ).fill( 0 ),
			stn_spe: Array( boardCount ).fill( 0 ),
			stn_grp: stnGrp,
			stn_fas: stnFas,
			stn_favg: stnFavg,
			snames: snames,
			maxlen: 32
		};
	};
	if ( OSApp.currentSession.fw183 === true ) {

		// If the controller is using firmware 1.8.3, then parse the script tag for variables
		return OSApp.Firmware.sendToOS( "/vs" ).done( function( stations ) {
			var names = /snames=\[(.*?)\];/.exec( stations ),
				masop = stations.match( /(?:masop|mo)\s?[=|:]\s?\[(.*?)\]/ );

			names = names[ 1 ].split( "," );
			names.pop();

			for ( var i = 0; i < names.length; i++ ) {
				names[ i ] = names[ i ].replace( /'/g, "" );
			}

			masop = OSApp.Utils.parseIntArray( masop[ 1 ].split( "," ) );

			OSApp.currentSession.controller.stations = {
				"snames": names,
				"masop": masop,
				"maxlen": names.length
			};
			callback();
		} );
	} else {
		return OSApp.Firmware.sendToOS( "/jn?pw=", "json" ).then(
			function( stations ) {
				OSApp.currentSession.controller.stations = stations;
				callback();
				return stations;
			},
			function() {
				// If station JSON is malformed, keep the UI online with safe defaults
				// so users can reconnect and correct station names.
				OSApp.currentSession.controller.stations = buildFallbackStations();
				callback();
				return OSApp.currentSession.controller.stations;
			}
		);
	}
};

OSApp.Sites.updateControllerOptions = function( callback ) {
	callback = callback || function() {};
	if ( OSApp.currentSession.fw183 === true ) {

		// If the controller is using firmware 1.8.3, then parse the script tag for variables
		return OSApp.Firmware.sendToOS( "/vo" ).done( function( options ) {
			var isOSPi = options.match( /var sd\s*=/ ),
				vars = {}, tmp, i, o;

			if ( isOSPi ) {
				var varsRegex = /(tz|htp|htp2|nbrd|seq|sdt|mas|mton|mtoff|urs|rst|wl|ipas)\s?[=|:]\s?([\w|\d|."]+)/gm,
					name;

				while ( ( tmp = varsRegex.exec( options ) ) !== null ) {
					name = tmp[ 1 ].replace( "nbrd", "ext" ).replace( "mtoff", "mtof" );
					vars[ name ] = +tmp[ 2 ];
				}
				vars.ext--;
				vars.fwv = "1.8.3-ospi";
			} else {
				var valid = [ 1, 2, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 25, 26 ];
				tmp = /var opts=\[(.*)\];/.exec( options );
				tmp = tmp[ 1 ].replace( /"/g, "" ).split( "," );

				for ( i = 0; i < tmp.length - 1; i = i + 4 ) {
					o = +tmp[ i + 3 ];
					if ( $.inArray( o, valid ) !== -1 ) {
						vars[ OSApp.Constants.keyIndex[ o ] ] = +tmp[ i + 2 ];
					}
				}
				vars.fwv = 183;
			}
			OSApp.currentSession.controller.options = vars;
			callback();
		} );
	} else {
		return OSApp.Firmware.sendToOS( "/jo?pw=", "json" ).done( function( options ) {
			OSApp.currentSession.controller.options = options;
			// Once connected, reconcile shared UI prefs with the device store.
			if ( OSApp.DeviceConfig && OSApp.DeviceConfig.syncAppSettings &&
				OSApp.currentSession.isControllerConnected() ) {
				OSApp.DeviceConfig.syncAppSettings();
			}
			callback();
		} );
	}
};

OSApp.Sites.updateControllerStatus = function( callback ) {
	callback = callback || function() {};
	if ( OSApp.currentSession.fw183 === true ) {

		// If the controller is using firmware 1.8.3, then parse the script tag for variables
		return OSApp.Firmware.sendToOS( "/sn0" ).then(
			function( status ) {
				var tmp = status.toString().match( /\d+/ );

				tmp = OSApp.Utils.parseIntArray( tmp[ 0 ].split( "" ) );

				OSApp.currentSession.controller.status = tmp;
				callback();
			},
			function() {
				OSApp.currentSession.controller.status = [];
			} );
	} else {
		return OSApp.Firmware.sendToOS( "/js?pw=", "json" ).then(
			function( status ) {
				OSApp.currentSession.controller.zigbeeStationStatus = status.zst || [];
				OSApp.currentSession.controller.status = status.sn;
				callback();
			},
			function() {
				OSApp.currentSession.controller.status = [];
			} );
	}
};

OSApp.Sites.updateControllerSettings = function( callback ) {
	callback = callback || function() {};
	if ( OSApp.currentSession.fw183 === true ) {

		// If the controller is using firmware 1.8.3, then parse the script tag for variables
		return OSApp.Firmware.sendToOS( "" ).then(
			function( settings ) {
				var varsRegex = /(ver|devt|nbrd|tz|en|rd|rs|mm|rdst|urs)\s?[=|:]\s?([\w|\d|."]+)/gm,
					loc = settings.match( /loc\s?[=|:]\s?["|'](.*)["|']/ ),
					lrun = settings.match( /lrun=\[(.*)\]/ ),
					ps = settings.match( /ps=\[(.*)\];/ ),
					vars = {}, tmp, i;

				ps = ps[ 1 ].split( "],[" );
				for ( i = ps.length - 1; i >= 0; i-- ) {
					ps[ i ] = OSApp.Utils.parseIntArray( ps[ i ].replace( /\[|\]/g, "" ).split( "," ) );
				}

				while ( ( tmp = varsRegex.exec( settings ) ) !== null ) {
					vars[ tmp[ 1 ] ] = +tmp[ 2 ];
				}

				vars.loc = loc[ 1 ];
				vars.ps = ps;
				vars.lrun = OSApp.Utils.parseIntArray( lrun[ 1 ].split( "," ) );

				OSApp.currentSession.controller.settings = vars;
			},
			function() {
				if ( OSApp.currentSession.controller.settings && OSApp.currentSession.controller.stations ) {
					var ps = [], i;
					for ( i = 0; i < OSApp.currentSession.controller.stations.maxlen; i++ ) {
						ps.push( [ 0, 0 ] );
					}
					OSApp.currentSession.controller.settings.ps = ps;
				}
			} );
	} else {
		return OSApp.Firmware.sendToOS( "/jc?pw=" ).then(
			function( settings ) {
				if ( typeof settings !== "object" ) {
					var parsedSettings = OSApp.Sites.parseControllerSettings( settings );
					if ( !parsedSettings ) {
						// Corrupted JSON returned. Display error modal with fw update links
						OSApp.Errors.showCorruptedJsonModal( settings, OSApp.currentSession );
						return false;
					}

					settings = parsedSettings.settings;
					if ( parsedSettings.corruptedWeatherOptions ) {
						OSApp.Sites.handleCorruptedWeatherOptions( parsedSettings.corruptedWeatherOptions );
					}
				}

				OSApp.Sites.applyControllerSettings( settings );
				callback();
			},
			function() {
				if ( OSApp.currentSession.controller.settings && OSApp.currentSession.controller.stations ) {
					var ps = [], i;
					for ( i = 0; i < OSApp.currentSession.controller.stations.maxlen; i++ ) {
						ps.push( [ 0, 0 ] );
					}
					OSApp.currentSession.controller.settings.ps = ps;
				}
			} );
	}
};

// Take over the controller settings (/jc, or "settings" of /ja) of a new connection
OSApp.Sites.applyControllerSettings = function( settings ) {
	if ( typeof settings.lrun === "undefined" ) {
		settings.lrun = [ 0, 0, 0, 0 ];
	}

	// Update the current coordinates if the user's location is using them
	if ( typeof settings.loc === "string" && settings.loc.match( OSApp.Constants.regex.GPS ) ) {
		var location = settings.loc.split( "," );
		OSApp.currentSession.coordinates = [ parseFloat( location[ 0 ] ), parseFloat( location[ 1 ] ) ];
	}

	OSApp.currentSession.controller.settings = settings;

	// If the controller already has push enabled, seed the local app
	// preference the first time we see it so native push can register
	// on installs that have never toggled the iOS checkbox yet.
	try {
		if ( settings.push && settings.push.en ) {
			var pushModeKey = OSApp.Analog && typeof OSApp.Analog.getPushModeStorageKey === "function" ?
				OSApp.Analog.getPushModeStorageKey() : "OSApp.Analog.pushNotificationMode";
			if ( localStorage.getItem( pushModeKey ) === null && OSApp.Analog && typeof OSApp.Analog.setPushEnabled === "function" ) {
				OSApp.Analog.setPushEnabled( true );
			}
		}
	} catch ( e ) { void e; }

	// Controller settings (incl. push opt-in + MAC) are now available,
	// so reconcile the FCM push subscription with the current state.
	if ( OSApp.Push && typeof OSApp.Push.syncPushRegistration === "function" ) {
		OSApp.Push.syncPushRegistration();
	}
};

OSApp.Sites.parseControllerSettings = function( settings ) {
	var matchWTO = /,"wto":\{.*?\}/,
		attempts = [ settings, settings.replace( /"2C"(?=[A-Za-z_][A-Za-z0-9_]*":)/g, "\",\"" ) ],
		i, parsed, wto;

	if ( typeof settings === "object" ) {
		return { settings: settings };
	}

	for ( i = 0; i < attempts.length; i++ ) {
		try {
			parsed = JSON.parse( attempts[ i ] );
			return { settings: parsed };
			//eslint-disable-next-line no-unused-vars
		} catch ( err ) {
			wto = attempts[ i ].match( matchWTO );
			if ( wto ) {
				try {
					parsed = JSON.parse( attempts[ i ].replace( matchWTO, "" ) );
					return {
						settings: parsed,
						corruptedWeatherOptions: wto
					};
					//eslint-disable-next-line no-unused-vars
				} catch ( e ) {
					// Continue to the next recovery attempt.
				}
			}
		}
	}

	return null;
};

OSApp.Sites.handleCorruptedWeatherOptions = function( wto ) {
	if ( OSApp.uiState.showWeatherOptionsCorruptedNotification ) {
		return;
	}

	OSApp.Notifications.addNotification( {
		title: OSApp.Language._( "Weather Options have Corrupted" ),
		desc: OSApp.Language._( "Click here to retrieve the partial weather option data" ),
		on: function() {
			var button = $( this ).parent(),
				popup = $(
					"<div data-role='popup' data-theme='a' class='modal ui-content' id='weatherOptionCorruption'>" +
						"<h3 class='center'>" +
							OSApp.Language._( "Weather option data has corrupted" ) +
						"</h3>" +
						"<h5 class='center'>" + OSApp.Language._( "Please note this may indicate other data corruption as well, please verify all settings." ) + "</h5>" +
						"<h6 class='center'>" + OSApp.Language._( "Below is the corrupt data which could not be parsed but may be useful for restoration." ) + "</h6>" +
						"<code>" +
							wto[ 0 ].substr( 7 ) +
						"</code>" +
						"<a class='ui-btn ui-corner-all ui-shadow red reset-options' style='width:80%;margin:5px auto;' href='#'>" +
							OSApp.Language._( "Reset All Options" ) +
						"</a>" +
						"<a class='ui-btn ui-corner-all ui-shadow submit' style='width:80%;margin:5px auto;' href='#'>" +
							OSApp.Language._( "Dismiss" ) +
						"</a>" +
					"</div>"
				);

			popup.find( ".submit" ).on( "click", function() {
				OSApp.Notifications.removeNotification( button );
				popup.popup( "close" );

				return false;
			} );

			popup.find( ".reset-options" ).on( "click", function() {
				OSApp.Notifications.removeNotification( button );
				popup.popup( "close" );
				OSApp.UIDom.resetAllOptions( function() {
					OSApp.Errors.showError( OSApp.Language._( "Settings have been saved" ) );
				} );

				return false;
			} );

			OSApp.UIDom.openPopup( popup );
			return false;
		}
	} );

	OSApp.uiState.handleCorruptedWeatherOptions = true;
};

OSApp.Sites.updateControllerStationSpecial = function( callback ) {
	callback = callback || function() {};

	return OSApp.Firmware.sendToOS( "/je?pw=", "json" ).then(
		function( special ) {
			OSApp.currentSession.controller.special = special || {};
			callback();
		},
		function() {
			// Always release the caller even on transport errors so UI elements
			// (e.g. the Station-Type dropdown) don't stay disabled forever.
			OSApp.currentSession.controller.special = {};
			try { callback(); } catch ( e ) { void e; }
		} );
};

// Change the current site (needs to be defined AFTER OSApp.Sites.checkConfigured!)
OSApp.Sites.updateSite = function( newsite, opts ) {
	opts = opts || {};

	OSApp.Storage.get( "sites", function( data ) {
		var sites = OSApp.Sites.parseSites( data.sites );
		if ( newsite in sites ) {
			OSApp.UIDom.closePanel( function() {
				OSApp.Storage.set( { "current_site":newsite }, function() {
					if ( opts.goSprinklers === true ) {
						OSApp.Sites.applySiteToSession( newsite, sites[ newsite ] );

						// Populate the panel site-selector; newLoad() alone does not, so
						// connecting via the "connect" button would leave the dropdown empty.
						OSApp.Sites.updateSiteList( Object.keys( sites ), newsite );

						// On the multi-version host the root bundle is only the site manager.
						// "Connect" must first learn the firmware version and forward to the
						// matching bundle; loading the controller here would run the newest
						// UI against whatever firmware answers.
						if ( OSApp.Sites.isRootPath() ) {
							OSApp.Sites.routeToVersion( newsite, sites[ newsite ] );
							return;
						}

						OSApp.Sites.newLoad();
						return;
					}

					if ( OSApp.Sites.isRootPath() ) {
						OSApp.Sites.routeToVersion( newsite, sites[ newsite ] );
					} else {
						localStorage.removeItem("show_sites");

						var baseHref = window.location.href.split("#")[0].split("?")[0];
						baseHref = baseHref.substring(0, baseHref.lastIndexOf("/"));
						baseHref = baseHref.replace(/\/[0-9]+\.[0-9]+\.[0-9]+(\.[0-9]+)?$/, "").replace(/\/dev$/, "");

						window.location.href = baseHref + "/index.html";
					}
				} );
			} );
		}
	} );
};

OSApp.Sites.fixPasswordHash = function( current ) {
	OSApp.Storage.get( [ "sites" ], function( data ) {
		var sites = OSApp.Sites.parseSites( data.sites );

		if ( !OSApp.Utils.isMD5( OSApp.currentSession.pass ) ) {
			var pw = md5( OSApp.currentSession.pass );

			OSApp.Firmware.sendToOS(
				"/sp?pw=&npw=" + encodeURIComponent( pw ) +
				"&cpw=" + encodeURIComponent( pw ), "json"
			).done( function( info ) {
				var result = info.result;

				if ( !result || result > 1 ) {
					return false;
				} else {
					sites[ current ].os_pw = OSApp.currentSession.pass = pw;
					OSApp.Storage.set( { "sites":JSON.stringify( sites ) }, () => OSApp.Network.cloudSaveSites() );
				}
			} );
		}
	} );
};

// Show popup for new device after populating device IP with selected result
OSApp.Sites.addFound = function( ip ) {
	$( "#site-select" ).one( "popupafterclose", function() {
		OSApp.Sites.showAddNew( ip );
	} ).popup( "close" );
};
