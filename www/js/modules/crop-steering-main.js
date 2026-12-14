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

// Crop steering main page (#cropsteering-main): the day with its phases, per
// table the live VWC/EC, the trace of the day with the shots, the day figures
// and the manual actions (shot now, pause, fill up to the target).
//
// Needs the extended /cg endpoint (strategy, overnight dryback, actions and
// "trace"); the setup page #cropsteering in irrigation-ext.js stays as it is.
// Requests, error handling and the sensor list come from OSApp.IrrigationExt.

var OSApp = OSApp || {};
OSApp.CropSteeringMain = OSApp.CropSteeringMain || {};

OSApp.CropSteeringMain.PAGE_ID = "cropsteering-main";
OSApp.CropSteeringMain.REFRESH_MS = 12000;
OSApp.CropSteeringMain.STORAGE_KEY = "csStartPage";

// Overnight dryback target band (% of the day's peak) per strategy
OSApp.CropSteeringMain.BANDS = { 1: [ 10, 20 ], 2: [ 25, 35 ] };

// On a first load these hashes lead to the start page; any other one is a deep link
OSApp.CropSteeringMain.START_HASHES = [ "", "#", "#sprinklers", "#cropsteering-main", "#cropsteering", "#loadingPage", "#start" ];

OSApp.CropSteeringMain._probe = { key: null, supported: null, waiting: [] };
OSApp.CropSteeringMain._state = { sid: null, data: null, trace: null, pause: {}, hint: "", seq: 0, busy: false };

// ============================================================================
// Pure helpers (covered by test/tests/crop_steering_main_checks.js)
// ============================================================================

// "8:05" for a minute of the day; 1440 gives "24:00"
OSApp.CropSteeringMain.hhmm = function( minutes ) {
	minutes = parseInt( minutes, 10 ) || 0;
	if ( minutes !== 1440 ) {
		minutes = ( ( minutes % 1440 ) + 1440 ) % 1440;
	}
	var h = Math.floor( minutes / 60 ),
		m = minutes % 60;
	return h + ":" + ( m < 10 ? "0" : "" ) + m;
};

// Controller time stamps are local device time stored as if it were UTC
OSApp.CropSteeringMain.epochMinute = function( epoch ) {
	return Math.floor( ( ( epoch % 86400 ) + 86400 ) % 86400 / 60 );
};

OSApp.CropSteeringMain.epochDay = function( epoch ) {
	return Math.floor( epoch / 86400 );
};

OSApp.CropSteeringMain.defaultBand = function( strategy ) {
	var band = OSApp.CropSteeringMain.BANDS[ strategy ];
	return band ? band.slice() : null;
};

// True when the zone carries a band that is not the default of its strategy
OSApp.CropSteeringMain.hasCustomBand = function( zone ) {
	var band = OSApp.CropSteeringMain.defaultBand( zone.str );
	if ( !band || typeof zone.dbl !== "number" || typeof zone.dbh !== "number" ) {
		return false;
	}
	return zone.dbl !== band[ 0 ] || zone.dbh !== band[ 1 ];
};

// Zone configuration with another strategy; the band follows unless it was tuned by hand
OSApp.CropSteeringMain.withStrategy = function( zone, strategy ) {
	var out = $.extend( {}, zone ),
		band = OSApp.CropSteeringMain.defaultBand( strategy );

	out.str = strategy;
	if ( band && !OSApp.CropSteeringMain.hasCustomBand( zone ) ) {
		out.dbl = band[ 0 ];
		out.dbh = band[ 1 ];
	}
	return out;
};

// Segments of the day band: dryback, P1 from p1, P2 from p2, dryback from p3.
// Returns [ { phase, from, to, left, width } ] with left/width in percent.
OSApp.CropSteeringMain.phaseBand = function( p1, p2, p3 ) {
	var clamp = function( v ) {
			return Math.max( 0, Math.min( 1440, parseInt( v, 10 ) || 0 ) );
		},
		marks, phases = [ 0, 1, 2, 0 ],
		out = [],
		i;

	p1 = clamp( p1 );
	p2 = Math.max( p1, clamp( p2 ) );
	p3 = Math.max( p2, clamp( p3 ) );
	marks = [ 0, p1, p2, p3, 1440 ];

	for ( i = 0; i < 4; i++ ) {
		if ( marks[ i + 1 ] > marks[ i ] ) {
			out.push( {
				phase: phases[ i ],
				from: marks[ i ],
				to: marks[ i + 1 ],
				left: marks[ i ] / 14.4,
				width: ( marks[ i + 1 ] - marks[ i ] ) / 14.4
			} );
		}
	}
	return out;
};

// Y axis for the trace: covers all valid values with a little head room and
// uses a step that gives at most six grid lines. Negative values mean "no reading".
OSApp.CropSteeringMain.axis = function( values ) {
	var steps = [ 0.5, 1, 2, 5, 10, 20, 25, 50 ],
		lo = Infinity,
		hi = -Infinity,
		ticks = [],
		step = 50,
		i, v, pad, min, max;

	for ( i = 0; i < values.length; i++ ) {
		v = values[ i ];
		if ( typeof v === "number" && isFinite( v ) && v >= 0 ) {
			lo = Math.min( lo, v );
			hi = Math.max( hi, v );
		}
	}
	if ( lo > hi ) {
		lo = 0;
		hi = 100;
	}

	pad = Math.max( ( hi - lo ) * 0.1, 0.5 );
	lo = Math.max( 0, lo - pad );
	hi = Math.min( 100, hi + pad );

	for ( i = 0; i < steps.length; i++ ) {
		if ( ( hi - lo ) / steps[ i ] <= 5 ) {
			step = steps[ i ];
			break;
		}
	}

	min = Math.floor( lo / step ) * step;
	max = Math.ceil( hi / step ) * step;
	if ( max <= min ) {
		max = min + step;
	}
	for ( v = min; v <= max + step / 1000; v += step ) {
		ticks.push( Math.round( v * 10 ) / 10 );
	}
	return { min: min, max: max, step: step, ticks: ticks };
};

// SVG path through the readings (one every "interval" minutes from 0:00);
// gaps (-1) break the line, a single reading between two gaps becomes a dot.
OSApp.CropSteeringMain.tracePath = function( vwc, interval, x, y ) {
	var path = "",
		open = false,
		i, px, py;

	for ( i = 0; i < vwc.length; i++ ) {
		if ( typeof vwc[ i ] !== "number" || vwc[ i ] < 0 ) {
			open = false;
			continue;
		}
		px = x( i * interval ).toFixed( 1 );
		py = y( vwc[ i ] ).toFixed( 1 );
		if ( open ) {
			path += " L" + px + " " + py;
		} else {
			path += ( path ? " " : "" ) + "M" + px + " " + py;
			if ( i + 1 >= vwc.length || typeof vwc[ i + 1 ] !== "number" || vwc[ i + 1 ] < 0 ) {
				path += " L" + px + " " + py;
			}
			open = true;
		}
	}
	return path;
};

// Minute of the last valid reading in a trace, -1 when there is none
OSApp.CropSteeringMain.lastValidMinute = function( trace ) {
	var vwc = trace && Array.isArray( trace.vwc ) ? trace.vwc : [],
		interval = trace && trace.int > 0 ? trace.int : 5,
		i;

	for ( i = vwc.length - 1; i >= 0; i-- ) {
		if ( typeof vwc[ i ] === "number" && vwc[ i ] >= 0 ) {
			return i * interval;
		}
	}
	return -1;
};

// Sum up the shots of a trace: metered volume where there is one, run time always
OSApp.CropSteeringMain.waterToday = function( shots ) {
	var out = { count: 0, seconds: 0, volume: 0, metered: 0 },
		i, shot;

	shots = Array.isArray( shots ) ? shots : [];
	for ( i = 0; i < shots.length; i++ ) {
		shot = shots[ i ];
		out.count++;
		out.seconds += Math.max( 0, Number( shot[ 4 ] ) || 0 );
		if ( typeof shot[ 5 ] === "number" && shot[ 5 ] >= 0 ) {
			out.volume += shot[ 5 ];
			out.metered++;
		}
	}
	return out;
};

// Upper end of the VWC ring: some room above the target, at most 100 %
OSApp.CropSteeringMain.ringMax = function( target ) {
	target = Number( target ) || 0;
	return Math.max( 20, Math.min( 100, Math.ceil( target * 1.3 / 10 ) * 10 ) );
};

// Upper end of the dryback scales: 40 % or enough for the band
OSApp.CropSteeringMain.dbScaleMax = function( high, values ) {
	var max = Math.max( 40, Math.ceil( ( ( Number( high ) || 0 ) + 5 ) / 10 ) * 10 ),
		i;

	values = values || [];
	for ( i = 0; i < values.length; i++ ) {
		if ( typeof values[ i ] === "number" && values[ i ] > max ) {
			max = Math.ceil( values[ i ] / 10 ) * 10;
		}
	}
	return Math.min( 100, max );
};

// Does a /cg reply come from a firmware with the main page functions?
// true/false when a zone shows it, null when there is no zone to look at.
OSApp.CropSteeringMain.replySupports = function( data ) {
	var zones = data && Array.isArray( data.zones ) ? data.zones : null;

	if ( !zones ) {
		return false;
	}
	if ( !zones.length ) {
		return null;
	}
	return typeof zones[ 0 ].str !== "undefined" || typeof zones[ 0 ].ndb !== "undefined";
};

// Message for the reason code of a refused action ("act":{"r":code})
OSApp.CropSteeringMain.actionMessage = function( code ) {
	var _ = OSApp.Language._,
		messages = {
			1: _( "No valid reading: without a valid VWC value there are no shots for this table." ),
			2: _( "Not possible right now: the station is running or queued, or the controller is disabled or paused." ),
			3: _( "The shots for today are used up." ),
			4: _( "The table is paused. Resume it first." ),
			5: _( "The shot size of this table is 0." ),
			6: _( "The target is already reached." ),
			100: _( "This station is not a crop steering table." ),
			101: _( "Crop steering is switched off." ),
			102: _( "The leak lockout is active. Acknowledge the alarm first." ),
			103: _( "The station queue is full." )
		};

	return messages[ code ] || ( _( "The controller refused the action." ) + " (" + code + ")" );
};

// ============================================================================
// Feature detection, menu entry and start page
// ============================================================================

OSApp.CropSteeringMain.isSupported = function() {
	var probe = OSApp.CropSteeringMain._probe,
		key = OSApp.IrrigationExt.sessionKey();

	return key !== null && key === probe.key && probe.supported === true;
};

// Ask the controller once per connection. A zone with "str" in the /cg reply
// means yes. Without any zone the reply does not tell, so a harmless action
// (resume station 0) is sent: only the newer firmware answers it with "act".
OSApp.CropSteeringMain.probe = function( callback ) {
	var probe = OSApp.CropSteeringMain._probe,
		key = OSApp.IrrigationExt.sessionKey(),
		finish = function( supported ) {
			var waiting = probe.waiting,
				i;

			if ( probe.key !== key ) {
				return;
			}
			probe.supported = supported;
			probe.waiting = [];
			for ( i = 0; i < waiting.length; i++ ) {
				waiting[ i ]( supported );
			}
		};

	callback = callback || function() {};

	if ( key === null ) {
		callback( false );
		return;
	}

	if ( key === probe.key ) {
		if ( probe.supported === null ) {
			probe.waiting.push( callback );
		} else {
			callback( probe.supported );
		}
		return;
	}

	probe.key = key;
	probe.supported = null;
	probe.waiting = [ callback ];

	if ( !OSApp.Firmware.checkOSVersion( 240 ) ) {
		finish( false );
		return;
	}

	OSApp.IrrigationExt.request( "cg" ).then( function( data ) {
		var supported = OSApp.CropSteeringMain.replySupports( data );

		if ( supported !== null ) {
			finish( supported );
			return;
		}
		OSApp.IrrigationExt.request( "cg", { sid: 0, pause: -1 } ).then( function( reply ) {
			finish( !!reply && typeof reply.act === "object" && reply.act !== null );
		}, function() {
			finish( false );
		} );
	}, function() {
		finish( false );
	} );
};

// Show or hide the side menu entry (called whenever the panel is updated)
OSApp.CropSteeringMain.updateMenu = function( panel, listview ) {
	var items = panel.find( ".csm-menu" ),
		apply = function( supported ) {
			if ( supported ) {
				items.removeClass( "hidden" ).css( "display", "" );
			} else {
				items.addClass( "hidden" );
			}
			if ( listview && listview.length && listview.data( "mobile-listview" ) ) {
				listview.listview( "refresh" );
			}
		};

	apply( OSApp.CropSteeringMain.isSupported() );
	OSApp.CropSteeringMain.probe( apply );
};

// "Crop steering as start page" is kept locally, one flag per site
OSApp.CropSteeringMain.siteKey = function() {
	var session = OSApp.currentSession || {};
	return String( session.currentSite || session.ip || "local" );
};

OSApp.CropSteeringMain.readStartSites = function() {
	var map = null;

	try {
		map = JSON.parse( OSApp.Storage.getItemSync( OSApp.CropSteeringMain.STORAGE_KEY ) );
	} catch {
		map = null;
	}
	return map && typeof map === "object" ? map : {};
};

OSApp.CropSteeringMain.isStartPage = function() {
	return OSApp.CropSteeringMain.readStartSites()[ OSApp.CropSteeringMain.siteKey() ] === 1;
};

OSApp.CropSteeringMain.setStartPage = function( on ) {
	var map = OSApp.CropSteeringMain.readStartSites();

	if ( on ) {
		map[ OSApp.CropSteeringMain.siteKey() ] = 1;
	} else {
		delete map[ OSApp.CropSteeringMain.siteKey() ];
	}
	OSApp.Storage.setItemSync( OSApp.CropSteeringMain.STORAGE_KEY, JSON.stringify( map ) );
};

// Called instead of OSApp.UIDom.goHome() once a controller is connected: with
// the start page option on, a controller that supports the main page and has
// crop steering running with at least one zone opens it instead of the
// station list. Everything else (and a controller that does not answer within
// a few seconds) goes home as before.
OSApp.CropSteeringMain.goStart = function( firstLoad ) {
	var main = OSApp.CropSteeringMain,
		hash = firstLoad ? ( window.location.hash || "" ) : "",
		done = false,
		timer = null,
		home = function() {
			if ( done ) {
				return;
			}
			done = true;
			clearTimeout( timer );
			OSApp.UIDom.goHome( firstLoad );
		};

	if ( !main.isStartPage() || main.START_HASHES.indexOf( hash ) === -1 || !OSApp.Firmware.checkOSVersion( 240 ) ) {
		OSApp.UIDom.goHome( firstLoad );
		return;
	}

	timer = setTimeout( home, 5000 );

	OSApp.IrrigationExt.request( "cg" ).then( function( data ) {
		if ( done ) {
			return;
		}
		if ( main.replySupports( data ) !== true || !data.en ) {
			home();
			return;
		}
		done = true;
		clearTimeout( timer );
		main._state.data = data;
		OSApp.UIDom.changePage( "#" + main.PAGE_ID, firstLoad ? {
			"firstLoad": true,
			"OSApp.UIDom.showLoading": false,
			"transition": "none"
		} : { "transition": "none" } );
	}, home );
};

// ============================================================================
// State helpers
// ============================================================================

OSApp.CropSteeringMain.zones = function() {
	var data = OSApp.CropSteeringMain._state.data;
	return data && Array.isArray( data.zones ) ? data.zones : [];
};

// The selected zone; falls back to the first one
OSApp.CropSteeringMain.currentZone = function() {
	var state = OSApp.CropSteeringMain._state,
		zones = OSApp.CropSteeringMain.zones(),
		i;

	for ( i = 0; i < zones.length; i++ ) {
		if ( zones[ i ].sid === state.sid ) {
			return zones[ i ];
		}
	}
	if ( zones.length ) {
		state.sid = zones[ 0 ].sid;
		return zones[ 0 ];
	}
	return null;
};

// Device time: minute of the day and day number. The trace reply carries
// both; without one the time of the last status update is used.
OSApp.CropSteeringMain.now = function() {
	var trace = OSApp.CropSteeringMain._state.trace,
		controller = OSApp.currentSession.controller || {},
		devt = controller.settings && controller.settings.devt ? controller.settings.devt :
			Math.floor( Date.now() / 1000 ) - new Date().getTimezoneOffset() * 60;

	if ( trace && typeof trace.now === "number" && typeof trace.day === "number" ) {
		return { min: trace.now, day: trace.day };
	}
	return { min: OSApp.CropSteeringMain.epochMinute( devt ), day: OSApp.CropSteeringMain.epochDay( devt ) };
};

OSApp.CropSteeringMain.dateText = function( day, weekday ) {
	var date = new Date( day * 86400000 ),
		options = weekday === "short" ? { weekday: "short", timeZone: "UTC" } :
			{ weekday: "long", day: "numeric", month: "long", timeZone: "UTC" };

	try {
		return date.toLocaleDateString( OSApp.Utils.getNumberLocale(), options );
	} catch {
		return date.toLocaleDateString( undefined, options );
	}
};

// "16:00" for a device time stamp, with "tomorrow" when it is not today
OSApp.CropSteeringMain.epochText = function( epoch, today ) {
	var main = OSApp.CropSteeringMain,
		text = main.hhmm( main.epochMinute( epoch ) );

	if ( main.epochDay( epoch ) > today ) {
		text += " (" + OSApp.Language._( "tomorrow" ) + ")";
	}
	return text;
};

// Suggested end of a pause: the end of the window, after that the next P1
OSApp.CropSteeringMain.pauseMinute = function( zone, nowMin ) {
	var chosen = OSApp.CropSteeringMain._state.pause[ zone.sid ];

	if ( typeof chosen === "number" ) {
		return chosen;
	}
	return nowMin < zone.p3 ? zone.p3 : zone.p1;
};

OSApp.CropSteeringMain.pct = function( value, digits ) {
	return OSApp.IrrigationExt.num( value, typeof digits === "number" ? digits : 1 ) + " %";
};

// ============================================================================
// Rendering
// ============================================================================

OSApp.CropSteeringMain.linksHtml = function() {
	var _ = OSApp.Language._,
		main = OSApp.CropSteeringMain;

	return "<a href='#' class='csm-btn csm-link-setup'>" + _( "Set up tables and phases" ) + "</a>" +
		"<a href='#' class='csm-link csm-link-home'>" + _( "To the normal station overview" ) + "</a>" +
		"<label class='csm-check'><input type='checkbox' data-role='none' class='csm-start'" + ( main.isStartPage() ? " checked='checked'" : "" ) + ">" +
			"<span>" + _( "Crop steering as start page" ) + "<small>" +
			_( "Opens this page instead of the station list after connecting, as long as crop steering is switched on. Saved in this app for this controller only." ) +
			"</small></span></label>";
};

OSApp.CropSteeringMain.emptyHtml = function( text ) {
	return "<section class='csm-card csm-empty'><p>" + text + "</p></section>" + OSApp.CropSteeringMain.linksHtml();
};

OSApp.CropSteeringMain.dayHtml = function( zone, now ) {
	var _ = OSApp.Language._,
		main = OSApp.CropSteeringMain,
		segments = main.phaseBand( zone.p1, zone.p2, zone.p3 ),
		marks = [ 0, zone.p1, zone.p2, zone.p3, 1440 ],
		band = "",
		ticks = "",
		last = -100,
		i, pos;

	for ( i = 0; i < segments.length; i++ ) {
		band += "<div class='csm-seg csm-ph" + segments[ i ].phase + "' style='width:" + segments[ i ].width.toFixed( 2 ) + "%'></div>";
	}

	// Leave out a label that would run into its neighbour
	for ( i = 0; i < marks.length; i++ ) {
		pos = marks[ i ] / 14.4;
		if ( i === 0 ) {
			ticks += "<span class='csm-tick-first'>" + main.hhmm( 0 ) + "</span>";
			last = 0;
		} else if ( i === marks.length - 1 ) {
			ticks += "<span class='csm-tick-last'>" + main.hhmm( 1440 ) + "</span>";
		} else if ( pos - last >= 11 && pos <= 86 ) {
			ticks += "<span style='left:" + pos.toFixed( 2 ) + "%'>" + main.hhmm( marks[ i ] ) + "</span>";
			last = pos;
		}
	}

	return "<section class='csm-card'>" +
		"<div class='csm-head'><h2>" + _( "Today" ) + ", " + main.dateText( now.day ) + "</h2>" +
			"<span class='csm-sub'>" + _( "now" ) + " " + main.hhmm( now.min ) + "</span></div>" +
		"<div class='csm-dayband'>" + band + "<div class='csm-now' style='left:" + ( now.min / 14.4 ).toFixed( 2 ) + "%'></div></div>" +
		"<div class='csm-dayticks'>" + ticks + "</div>" +
		"<div class='csm-legend'>" +
			"<span><i class='csm-box csm-ph0'></i>" + _( "Dryback" ) + "</span>" +
			"<span><i class='csm-box csm-ph1'></i>" + _( "P1 Saturation" ) + "</span>" +
			"<span><i class='csm-box csm-ph2'></i>" + _( "P2 Maintenance" ) + "</span>" +
		"</div>" +
		"</section>";
};

OSApp.CropSteeringMain.strategyHtml = function( zone ) {
	var _ = OSApp.Language._,
		strategy = parseInt( zone.str, 10 ) || 0,
		band = OSApp.IrrigationExt.num( zone.dbl, 1 ) + "–" + OSApp.IrrigationExt.num( zone.dbh, 1 ) + " %",
		text;

	if ( strategy === 1 ) {
		text = _( "Vegetative: small dryback overnight (target %band%), frequent small shots in P2. Promotes leaf and root growth." );
	} else if ( strategy === 2 ) {
		text = _( "Generative: strong dryback overnight (target %band%), few large shots in P2. Promotes flowering and fruit set." );
	} else {
		text = _( "No strategy selected for this table: the dryback overnight is not rated." );
	}

	return "<section class='csm-card'>" +
		"<div class='csm-head'><h2>" + _( "Strategy" ) + "</h2><span class='csm-sub'>" + OSApp.IrrigationExt.stationName( zone.sid ) + "</span></div>" +
		"<div class='csm-seg2' role='group' aria-label='" + _( "Strategy" ) + "'>" +
			"<a href='#' class='csm-str" + ( strategy === 1 ? " csm-on" : "" ) + "' data-str='1' aria-pressed='" + ( strategy === 1 ) + "'>" + _( "Vegetative" ) + "</a>" +
			"<a href='#' class='csm-str" + ( strategy === 2 ? " csm-on" : "" ) + "' data-str='2' aria-pressed='" + ( strategy === 2 ) + "'>" + _( "Generative" ) + "</a>" +
		"</div>" +
		"<p class='csm-text'>" + text.replace( "%band%", band ) + "</p>" +
		"</section>";
};

OSApp.CropSteeringMain.tabsHtml = function( zones, current ) {
	var html = "",
		i, zone, dot;

	for ( i = 0; i < zones.length; i++ ) {
		zone = zones[ i ];
		dot = !zone.ok ? "csm-dot-bad" : ( zone.pau ? "csm-dot-paused" : "csm-dot-ok" );
		html += "<a href='#' role='tab' class='csm-tab" + ( zone.sid === current.sid ? " csm-on" : "" ) + "' data-sid='" + zone.sid + "' aria-selected='" + ( zone.sid === current.sid ) + "'>" +
			"<i class='csm-dot " + dot + "'></i>" + OSApp.IrrigationExt.stationName( zone.sid ) + "</a>";
	}
	return "<div class='csm-tabs' role='tablist'>" + html + "</div>";
};

OSApp.CropSteeringMain.ringSvg = function( zone ) {
	var main = OSApp.CropSteeringMain,
		circumference = 2 * Math.PI * 62,
		max = main.ringMax( zone.vt ),
		frac = function( v ) {
			return Math.max( 0, Math.min( 1, ( Number( v ) || 0 ) / max ) );
		},
		valid = !!zone.ok,
		cls = !valid ? "csm-ring-none" : ( zone.vwc >= zone.vm - 0.3 ? "csm-ring-ok" : "csm-ring-low" );

	return "<svg viewBox='0 0 150 150' role='img'>" +
		"<circle class='csm-ring-track' cx='75' cy='75' r='62'/>" +
		"<circle class='csm-ring-band' cx='75' cy='75' r='62' stroke-dasharray='" + ( ( frac( zone.vt ) - frac( zone.vm ) ) * circumference ).toFixed( 1 ) + " " + circumference.toFixed( 1 ) +
			"' stroke-dashoffset='" + ( -frac( zone.vm ) * circumference ).toFixed( 1 ) + "' transform='rotate(-90 75 75)'/>" +
		( valid && frac( zone.vwc ) > 0 ? "<circle class='csm-ring-value " + cls + "' cx='75' cy='75' r='62' stroke-dasharray='" + ( frac( zone.vwc ) * circumference ).toFixed( 1 ) + " " + circumference.toFixed( 1 ) +
			"' transform='rotate(-90 75 75)'/>" : "" ) +
		"</svg>";
};

OSApp.CropSteeringMain.nextText = function( zone, now ) {
	var _ = OSApp.Language._,
		main = OSApp.CropSteeringMain,
		phase = parseInt( zone.ph, 10 ) || 0;

	if ( !zone.ok || zone.pau ) {
		return _( "suspended" );
	}
	if ( zone.next && zone.next > now.day * 86400 + now.min * 60 + 59 ) {
		return main.epochText( zone.next, now.day );
	}
	if ( zone.max && zone.n >= zone.max ) {
		return _( "none left today" );
	}
	if ( phase === 0 ) {
		return now.min < zone.p1 ? _( "from" ) + " " + main.hhmm( zone.p1 ) : "–";
	}
	return _( "as soon as" ) + " < " + main.pct( phase === 1 ? zone.vt : zone.vm );
};

OSApp.CropSteeringMain.zoneHtml = function( zone, now, trace ) {
	var _ = OSApp.Language._,
		main = OSApp.CropSteeringMain,
		ext = OSApp.IrrigationExt,
		phase = parseInt( zone.ph, 10 ) || 0,
		phases = [ _( "Dryback" ), _( "P1 Saturation" ), _( "P2 Maintenance" ) ],
		valid = !!zone.ok,
		ecSensor = zone.ec ? ext.getSensor( zone.ec ) : null,
		scale = main.dbScaleMax( zone.dbh, [ zone.ndb ] ),
		hasBand = zone.dbh > zone.dbl,
		known = typeof zone.ndb === "number" && zone.ndb >= 0,
		rating = { "-1": _( "below target" ), "0": _( "in target" ), "1": _( "above target" ) }[ String( zone.dbr ) ],
		since = main.lastValidMinute( trace ),
		html;

	html = "<section class='csm-card csm-zone'>" +
		"<div class='csm-head csm-head-top'>" +
			"<div><h2 class='csm-zone-name'>" + ext.stationName( zone.sid ) + "</h2>" +
				"<div class='csm-sub'>" + _( "Station" ) + " " + ( zone.sid + 1 ) + " · " + _( "Sensor" ) + " " + ext.sensorName( zone.sn ) + "</div></div>" +
			"<span class='csm-pill csm-ph" + phase + "'>" + phases[ phase ] + "</span>" +
		"</div>";

	if ( !valid ) {
		html += "<div class='csm-alert' role='alert'>" +
			"<svg width='20' height='20' viewBox='0 0 24 24' aria-hidden='true'><path d='M12 9v4M12 17h.01'/><path d='M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z'/></svg>" +
			"<span><b>" + ( since >= 0 ? _( "No valid reading since" ) + " " + main.hhmm( since ) + "." : _( "No valid reading." ) ) + "</b> " +
			_( "Until then there are no shots for this table. Check sensor and cable." ) + "</span></div>";
	}
	if ( zone.pau ) {
		html += "<div class='csm-info'><b>" + _( "Paused until" ) + " " + main.epochText( zone.pau, now.day ) + ".</b> " +
			_( "Shots for this table are suspended, the measurement goes on." ) + "</div>";
	}
	if ( zone.fill > 0 ) {
		html += "<div class='csm-info'><b>" + _( "Filling up to the target." ) + "</b> " + _( "Shots left in this run:" ) + " " + zone.fill + "</div>";
	}

	html += "<div class='csm-live'>" +
			"<div class='csm-ring'>" + main.ringSvg( zone ) +
				"<div class='csm-ring-text'><b>" + ( valid ? main.pct( zone.vwc ) : "-- %" ) + "</b><span>" + _( "VWC now" ) + "</span></div></div>" +
			"<div class='csm-facts'>" +
				"<div><span>" + _( "Target / maintenance" ) + "</span><b>" + main.pct( zone.vt ) + " / " + main.pct( zone.vm ) + "</b></div>" +
				( zone.ec ? "<div><span>" + _( "Substrate EC" ) + "</span><b>" +
					( zone.ecok ? ext.num( zone.ecv, 2 ) + " " + ( ecSensor && ecSensor.unit ? ext.esc( ecSensor.unit ) : "mS/cm" ) : "–" ) + "</b></div>" : "" ) +
				"<div><span>" + _( "Next shot not before" ) + "</span><b>" + main.nextText( zone, now ) + "</b></div>" +
			"</div>" +
		"</div>";

	html += "<div class='csm-db'>" +
			"<div class='csm-db-head'><span>" + _( "Dryback overnight" ) + "</span><b>" +
				( known ? main.pct( zone.ndb ) : "" ) +
				( hasBand ? ( known ? " · " : "" ) + _( "Target" ) + " " + ext.num( zone.dbl, 1 ) + "–" + ext.num( zone.dbh, 1 ) + " %" : ( known ? "" : "–" ) ) +
				( known && rating ? " · " + rating : "" ) + "</b></div>" +
			"<div class='csm-db-bar'>" +
				( hasBand ? "<div class='csm-db-band' style='left:" + ( zone.dbl / scale * 100 ).toFixed( 1 ) + "%;width:" + ( ( zone.dbh - zone.dbl ) / scale * 100 ).toFixed( 1 ) + "%'></div>" : "" ) +
				( known ? "<div class='csm-db-mark' style='left:" + Math.min( 100, zone.ndb / scale * 100 ).toFixed( 1 ) + "%'></div>" : "" ) +
			"</div>" +
			"<div class='csm-db-scale'><span>0 %</span><span>" + ( scale / 2 ) + " %</span><span>" + scale + " %</span></div>" +
		"</div>" +
		"</section>";

	return html;
};

OSApp.CropSteeringMain.chartSvg = function( zone, trace, now ) {
	var main = OSApp.CropSteeringMain,
		vwc = Array.isArray( trace.vwc ) ? trace.vwc : [],
		shots = Array.isArray( trace.shots ) ? trace.shots : [],
		interval = trace.int > 0 ? trace.int : 5,
		axis = main.axis( vwc.concat( [ zone.vt, zone.vm ] ) ),
		x = function( t ) {
			return 28 + t / 1440 * 300;
		},
		y = function( v ) {
			return 10 + ( axis.max - v ) / ( axis.max - axis.min ) * 156;
		},
		kinds = { 1: "csm-k1", 2: "csm-k2", 3: "csm-k3", 4: "csm-k4" },
		svg = "<svg class='csm-chart' viewBox='0 0 334 200' role='img' aria-label='" + OSApp.Language._( "VWC over the day with target band and shots" ) + "'>",
		hours = [ 0, 6, 12, 18, 24 ],
		i;

	svg += "<rect class='csm-chart-band' x='28' y='" + y( zone.vt ).toFixed( 1 ) + "' width='300' height='" + Math.max( 0, y( zone.vm ) - y( zone.vt ) ).toFixed( 1 ) + "'/>";

	for ( i = 0; i < axis.ticks.length; i++ ) {
		svg += "<text class='csm-chart-label' x='22' y='" + ( y( axis.ticks[ i ] ) + 3 ).toFixed( 1 ) + "' text-anchor='end'>" + axis.ticks[ i ] + "</text>" +
			"<line class='csm-chart-grid' x1='28' x2='328' y1='" + y( axis.ticks[ i ] ).toFixed( 1 ) + "' y2='" + y( axis.ticks[ i ] ).toFixed( 1 ) + "'/>";
	}

	svg += "<line class='csm-chart-vt' x1='28' x2='328' y1='" + y( zone.vt ).toFixed( 1 ) + "' y2='" + y( zone.vt ).toFixed( 1 ) + "'/>" +
		"<line class='csm-chart-vm' x1='28' x2='328' y1='" + y( zone.vm ).toFixed( 1 ) + "' y2='" + y( zone.vm ).toFixed( 1 ) + "'/>";

	for ( i = 0; i < shots.length; i++ ) {
		svg += "<rect class='" + ( kinds[ shots[ i ][ 1 ] ] || "csm-k3" ) + "' x='" + ( x( shots[ i ][ 0 ] ) - 1.5 ).toFixed( 1 ) + "' y='166' width='3' height='14'/>";
	}

	svg += "<path class='csm-chart-line' d='" + main.tracePath( vwc, interval, x, y ) + "'/>" +
		"<line class='csm-chart-now' x1='" + x( now.min ).toFixed( 1 ) + "' x2='" + x( now.min ).toFixed( 1 ) + "' y1='10' y2='182'/>";

	for ( i = 0; i < hours.length; i++ ) {
		svg += "<text class='csm-chart-label' x='" + x( hours[ i ] * 60 ).toFixed( 0 ) + "' y='196' text-anchor='" + ( i === 0 ? "start" : ( i === hours.length - 1 ? "end" : "middle" ) ) + "'>" +
			hours[ i ] + ( i === hours.length - 1 ? " h" : "" ) + "</text>";
	}
	return svg + "</svg>";
};

OSApp.CropSteeringMain.traceHtml = function( zone, trace, now ) {
	var _ = OSApp.Language._,
		main = OSApp.CropSteeringMain,
		body;

	if ( !trace ) {
		body = "<p class='csm-text csm-wait'>" + _( "Loading the trace ..." ) + "</p>";
	} else if ( !trace.tr ) {
		body = "<p class='csm-text'>" + _( "The controller keeps the trace of the day for the first 16 tables only. There is none for this table." ) + "</p>";
	} else {
		body = main.chartSvg( zone, trace, now ) +
			"<div class='csm-legend'>" +
				"<span><i class='csm-dash csm-dash-vt'></i>" + _( "Target" ) + " " + main.pct( zone.vt ) + "</span>" +
				"<span><i class='csm-dash csm-dash-vm'></i>" + _( "Maintenance" ) + " " + main.pct( zone.vm ) + "</span>" +
				"<span><i class='csm-bar csm-k1'></i>" + _( "Shot P1" ) + "</span>" +
				"<span><i class='csm-bar csm-k2'></i>" + _( "Shot P2" ) + "</span>" +
				"<span><i class='csm-bar csm-k3'></i>" + _( "Manual" ) + "</span>" +
				"<span><i class='csm-bar csm-k4'></i>" + _( "Fill-up" ) + "</span>" +
			"</div>";
	}

	return "<section class='csm-card csm-trace'>" +
		"<div class='csm-head'><h2>" + _( "Trace today" ) + "</h2><span class='csm-sub'>" + _( "VWC % · shots" ) + "</span></div>" +
		body + "</section>";
};

OSApp.CropSteeringMain.statsHtml = function( zone, trace ) {
	var _ = OSApp.Language._,
		main = OSApp.CropSteeringMain,
		ext = OSApp.IrrigationExt,
		hasTrace = !!trace && !!trace.tr,
		water = main.waterToday( hasTrace ? trace.shots : [] ),
		dropped = hasTrace && trace.drop > 0 ? " · " + _( "without older shots:" ) + " " + trace.drop : "",
		waterValue, waterSub,
		stat = function( label, value, sub ) {
			return "<div class='csm-stat'><span>" + label + "</span><b>" + value + "</b><small>" + sub + "</small></div>";
		};

	if ( !hasTrace ) {
		waterValue = "–";
		waterSub = _( "no trace for this table" );
	} else if ( water.metered > 0 ) {
		waterValue = ext.num( water.volume, OSApp.Utils.getFlowPrecision ? OSApp.Utils.getFlowPrecision() : 1 ) + " L";
		waterSub = _( "metered by the flow sensor" ) + dropped;
	} else {
		waterValue = ext.formatDuration( water.seconds );
		waterSub = _( "run time, no metered volume" ) + dropped;
	}

	return "<section class='csm-stats'>" +
		stat( _( "Shots today" ), ( parseInt( zone.n, 10 ) || 0 ) + ( zone.max ? " / " + zone.max : "" ), zone.shot + " " + _( "s per shot" ) ) +
		stat( _( "Water today" ), waterValue, waterSub ) +
		stat( _( "Peak today" ), zone.peak > 0 ? main.pct( zone.peak ) : "–", zone.pk1 > 0 ? _( "day before:" ) + " " + main.pct( zone.pk1 ) : _( "VWC since P1" ) ) +
		stat( _( "Dryback so far" ), main.pct( zone.db ), _( "points below the peak" ) ) +
		"</section>";
};

OSApp.CropSteeringMain.actionsHtml = function( zone, now ) {
	var _ = OSApp.Language._,
		main = OSApp.CropSteeringMain,
		state = main._state,
		until = main.pauseMinute( zone, now.min ),
		blocked = !zone.ok || !!zone.pau,
		hint = state.hint;

	if ( !hint ) {
		hint = !zone.ok ? _( "Without a valid reading the controller refuses shots." ) :
			( zone.pau ? _( "The table is paused." ) : _( "A manual shot counts as a shot of the day and restarts the pause after a shot." ) );
	}

	return "<section class='csm-actions'>" +
		"<a href='#' class='csm-btn csm-btn-main csm-shot" + ( blocked ? " csm-muted" : "" ) + "'>" +
			"<svg width='20' height='20' viewBox='0 0 24 24' aria-hidden='true'><path d='M12 2.7S6 9.3 6 14a6 6 0 0 0 12 0c0-4.7-6-11.3-6-11.3z'/></svg>" +
			_( "Shot now" ) + " (" + zone.shot + " s)</a>" +
		"<div class='csm-actions-row'>" +
			( zone.pau ? "<a href='#' class='csm-btn csm-resume' aria-pressed='true'>" + _( "Resume" ) + "</a>" :
				"<a href='#' class='csm-btn csm-pause'>" + _( "Pause until" ) + " <span class='csm-pause-label'>" + main.hhmm( until ) + "</span></a>" ) +
			( zone.fill > 0 ? "<a href='#' class='csm-btn csm-fill-stop' aria-pressed='true'>" + _( "Stop filling" ) + "</a>" :
				"<a href='#' class='csm-btn csm-fill'>" + _( "Fill to target" ) + "</a>" ) +
		"</div>" +
		( zone.pau ? "" : "<label class='csm-pause-pick'><span>" + _( "Pause until (time)" ) + "</span>" +
			"<input type='time' data-role='none' class='csm-pause-time' value='" + OSApp.IrrigationExt.minToHHMM( until ) + "'></label>" ) +
		"<p class='csm-hint'>" + hint + "</p>" +
		"</section>";
};

OSApp.CropSteeringMain.shotsHtml = function( zone, trace ) {
	var _ = OSApp.Language._,
		main = OSApp.CropSteeringMain,
		ext = OSApp.IrrigationExt,
		names = { 1: "P1", 2: "P2", 3: _( "Manual" ), 4: _( "Fill-up" ) },
		shots = trace && trace.tr && Array.isArray( trace.shots ) ? trace.shots.slice().reverse().slice( 0, 8 ) : [],
		rows = "",
		i, shot;

	for ( i = 0; i < shots.length; i++ ) {
		shot = shots[ i ];
		rows += "<div class='csm-shot-row'>" +
			"<b>" + main.hhmm( shot[ 0 ] ) + "</b>" +
			"<span class='csm-kind csm-k" + ( names[ shot[ 1 ] ] ? shot[ 1 ] : 3 ) + "'>" + ( names[ shot[ 1 ] ] || names[ 3 ] ) + "</span>" +
			"<span class='csm-change'>" + ( shot[ 2 ] >= 0 ? ext.num( shot[ 2 ], 1 ) : "–" ) + " → " + ( shot[ 3 ] >= 0 ? ext.num( shot[ 3 ], 1 ) + " %" : "…" ) + "</span>" +
			"<span class='csm-dur'>" + ( parseInt( shot[ 4 ], 10 ) || 0 ) + " s</span>" +
			"<span class='csm-vol'>" + ( typeof shot[ 5 ] === "number" && shot[ 5 ] >= 0 ? ext.num( shot[ 5 ], 2 ) + " L" : "–" ) + "</span>" +
			"</div>";
	}

	if ( !rows ) {
		rows = "<p class='csm-text'>" + ( trace && !trace.tr ? _( "No shot list for this table." ) : _( "No shot yet today." ) ) + "</p>";
	}

	return "<section class='csm-card csm-shots'><div class='csm-head'><h2>" + _( "Latest shots" ) + "</h2>" +
		( trace && trace.drop > 0 ? "<span class='csm-sub'>" + _( "older ones not listed:" ) + " " + trace.drop + "</span>" : "" ) +
		"</div>" + rows + "</section>";
};

OSApp.CropSteeringMain.weekHtml = function( zone, trace ) {
	var _ = OSApp.Language._,
		main = OSApp.CropSteeringMain,
		ext = OSApp.IrrigationExt,
		hist = trace && Array.isArray( trace.hist ) ? trace.hist.slice( -7 ) : [],
		withEc = !!zone.ec,
		bars = "",
		labels = "",
		values = [],
		scale, i, db, ec, inBand;

	for ( i = 0; i < hist.length; i++ ) {
		values.push( hist[ i ][ 1 ] );
		if ( hist[ i ][ 2 ] >= 0 ) {
			withEc = true;
		}
	}
	scale = main.dbScaleMax( zone.dbh, values );

	for ( i = 0; i < hist.length; i++ ) {
		db = hist[ i ][ 1 ];
		ec = hist[ i ][ 2 ];
		inBand = db >= 0 && zone.dbh > zone.dbl && db >= zone.dbl && db <= zone.dbh;
		bars += "<div class='csm-week-col'><span>" + ( db >= 0 ? ext.num( db, 0 ) + " %" : "–" ) + "</span>" +
			"<div class='csm-week-bar" + ( inBand ? " csm-in" : "" ) + ( db >= 0 ? "" : " csm-none" ) + "' style='height:" + ( db >= 0 ? Math.round( db / scale * 82 + 6 ) : 3 ) + "px'></div></div>";
		labels += "<div><div>" + main.dateText( hist[ i ][ 0 ], "short" ) + "</div>" +
			( withEc ? "<div class='csm-week-ec'>" + ( ec >= 0 ? ext.num( ec, 1 ) : "–" ) + "</div>" : "" ) + "</div>";
	}

	return "<section class='csm-card csm-week'>" +
		"<div class='csm-head'><h2>" + ( withEc ? _( "Dryback and EC, 7 days" ) : _( "Dryback, 7 days" ) ) + "</h2></div>" +
		( hist.length ?
			"<div class='csm-week-bars'>" + bars + "</div><div class='csm-week-labels'>" + labels + "</div>" +
			"<p class='csm-hint'>" + _( "Bars: dryback overnight in % of the day's peak, green inside the target band." ) +
				( withEc ? " " + _( "Below: EC." ) : "" ) + "</p>" :
			"<p class='csm-text'>" + ( trace ? _( "No values yet. The first one appears after the first night." ) : _( "Loading the trace ..." ) ) + "</p>" ) +
		"</section>";
};

OSApp.CropSteeringMain.render = function( page ) {
	var _ = OSApp.Language._,
		main = OSApp.CropSteeringMain,
		state = main._state,
		data = state.data,
		body = page.find( ".irx-body" ),
		zones = main.zones(),
		controller = OSApp.currentSession.controller || {},
		html = "",
		zone, now, trace;

	if ( !data ) {
		return;
	}

	// Do not pull the time picker away from under the finger
	if ( body.find( ".csm-pause-time" ).is( ":focus" ) ) {
		return;
	}

	if ( zones.length && main.replySupports( data ) !== true ) {
		body.html( OSApp.IrrigationExt.notice( _( "This page needs a newer controller firmware with the crop steering extensions (strategy, actions and trace)." ), "irx-warn" ) +
			main.linksHtml() );
		return;
	}
	if ( !data.en ) {
		body.html( main.emptyHtml( _( "Crop steering is switched off. Switch it on in the setup and add a table with a substrate moisture sensor." ) ) );
		return;
	}
	if ( !zones.length ) {
		body.html( main.emptyHtml( _( "No tables yet. Add a station with a substrate moisture sensor in the setup." ) ) );
		return;
	}

	zone = main.currentZone();
	trace = state.trace && state.trace.sid === zone.sid ? state.trace : null;
	now = main.now();

	if ( controller.settings && controller.settings.en === 0 ) {
		html += OSApp.IrrigationExt.notice( _( "The controller is disabled: no shots are given." ), "irx-warn" );
	}

	html += main.dayHtml( zone, now ) +
		main.strategyHtml( zone ) +
		main.tabsHtml( zones, zone ) +
		main.zoneHtml( zone, now, trace ) +
		main.traceHtml( zone, trace, now ) +
		main.statsHtml( zone, trace ) +
		main.actionsHtml( zone, now ) +
		main.shotsHtml( zone, trace ) +
		main.weekHtml( zone, trace ) +
		main.linksHtml();

	body.html( html );
};

// ============================================================================
// Loading and actions
// ============================================================================

// Take a /cg reply: show it and fetch the trace of the selected table
OSApp.CropSteeringMain.take = function( page, data ) {
	var main = OSApp.CropSteeringMain;

	main._state.data = data;
	$.mobile.loading( "hide" );
	main.render( page );
	main.loadTrace( page );
};

OSApp.CropSteeringMain.loadTrace = function( page ) {
	var main = OSApp.CropSteeringMain,
		state = main._state,
		data = state.data,
		zone = main.currentZone(),
		sid;

	if ( !zone || !data.en || main.replySupports( data ) !== true ) {
		return;
	}
	sid = zone.sid;

	OSApp.IrrigationExt.request( "cg", { sid: sid, trace: 1 } ).then( function( trace ) {
		if ( state.sid !== sid || !state.data ) {
			return;
		}
		state.trace = trace;
		main.render( page );
	}, function() {

		// Keep the curve that is on screen; the next refresh tries again
	} );
};

OSApp.CropSteeringMain.refresh = function( page, loud ) {
	var main = OSApp.CropSteeringMain,
		state = main._state,
		seq = ++state.seq;

	OSApp.IrrigationExt.request( "cg" ).then( function( data ) {
		if ( seq !== state.seq ) {
			return;
		}
		main.take( page, data );
	}, function() {
		$.mobile.loading( "hide" );
		if ( loud && !state.data ) {
			page.find( ".irx-body" ).html( OSApp.IrrigationExt.unsupportedNotice() + main.linksHtml() );
		}
	} );
};

// Send an action for the selected table. The reply is the /cg object plus
// "act":{"sid":x,"r":code}; r = 0 means done, anything else is the reason.
OSApp.CropSteeringMain.act = function( page, params, doneHint ) {
	var main = OSApp.CropSteeringMain,
		state = main._state,
		zone = main.currentZone(),
		query = {},
		key;

	if ( !zone || state.busy ) {
		return;
	}

	query.sid = zone.sid;
	for ( key in params ) {
		if ( Object.prototype.hasOwnProperty.call( params, key ) ) {
			query[ key ] = params[ key ];
		}
	}

	state.busy = true;
	state.seq++;
	$.mobile.loading( "show" );

	OSApp.IrrigationExt.request( "cg", query ).then( function( data ) {
		var code = data.act && typeof data.act.r === "number" ? data.act.r : -1;

		state.busy = false;
		state.hint = code === 0 ? doneHint : "";
		main.take( page, data );
		if ( code !== 0 ) {
			OSApp.Errors.showError( code === -1 ? OSApp.Language._( "The controller did not confirm the action." ) : main.actionMessage( code ), 4000 );
		}
	}, function( reply ) {
		state.busy = false;
		OSApp.IrrigationExt.showFailure( reply );
	} );
};

// Switch the strategy of the selected table: the whole configuration is saved again
OSApp.CropSteeringMain.setStrategy = function( page, strategy ) {
	var main = OSApp.CropSteeringMain,
		state = main._state,
		zone = main.currentZone(),
		config, i;

	if ( !zone || state.busy || ( parseInt( zone.str, 10 ) || 0 ) === strategy ) {
		return;
	}

	config = OSApp.IrrigationExt.cgConfig( state.data );
	for ( i = 0; i < config.zones.length; i++ ) {
		if ( config.zones[ i ].sid === zone.sid ) {
			config.zones[ i ] = main.withStrategy( config.zones[ i ], strategy );
		}
	}

	state.busy = true;
	state.seq++;
	state.hint = "";
	$.mobile.loading( "show" );

	OSApp.IrrigationExt.save( "cg", config, OSApp.IrrigationExt.CG_ZONE_DEFAULTS ).then( function( data ) {
		state.busy = false;
		main.take( page, data );

		// Right after a save the controller has not read the sensors again and
		// reports every table without a valid reading; look again shortly
		setTimeout( function() {
			if ( state.data && !state.busy && page.hasClass( "ui-page-active" ) ) {
				main.refresh( page, false );
			}
		}, 2500 );
	}, function( reply ) {
		state.busy = false;
		OSApp.IrrigationExt.showFailure( reply );
	} );
};

OSApp.CropSteeringMain.bindEvents = function( page ) {
	var _ = OSApp.Language._,
		main = OSApp.CropSteeringMain,
		state = main._state;

	page.on( "click", ".csm-tab", function() {
		var sid = parseInt( $( this ).data( "sid" ), 10 );

		if ( sid !== state.sid ) {
			state.sid = sid;
			state.trace = state.trace ? { now: state.trace.now, day: state.trace.day, sid: -1 } : null;
			state.hint = "";
			main.render( page );
			main.loadTrace( page );
		}
		return false;
	} );

	page.on( "click", ".csm-str", function() {
		main.setStrategy( page, parseInt( $( this ).data( "str" ), 10 ) );
		return false;
	} );

	page.on( "click", ".csm-shot", function() {
		main.act( page, { shot: 1 }, _( "Shot triggered." ) );
		return false;
	} );

	page.on( "click", ".csm-pause", function() {
		var zone = main.currentZone(),
			picked = OSApp.IrrigationExt.hhmmToMin( page.find( ".csm-pause-time" ).val() );

		if ( zone ) {
			main.act( page, { pause: picked === null ? main.pauseMinute( zone, main.now().min ) : picked }, _( "Table paused." ) );
		}
		return false;
	} );

	page.on( "click", ".csm-resume", function() {
		main.act( page, { pause: -1 }, _( "Table resumed." ) );
		return false;
	} );

	page.on( "click", ".csm-fill", function() {
		var zone = main.currentZone();

		if ( zone ) {
			OSApp.UIDom.areYouSure( _( "Give shots until the target VWC is reached?" ), OSApp.IrrigationExt.stationName( zone.sid ), function() {
				main.act( page, { fill: 1 }, _( "Filling up to the target started." ) );
			} );
		}
		return false;
	} );

	page.on( "click", ".csm-fill-stop", function() {
		main.act( page, { fill: 0 }, _( "Filling stopped." ) );
		return false;
	} );

	page.on( "change input", ".csm-pause-time", function() {
		var zone = main.currentZone(),
			picked = OSApp.IrrigationExt.hhmmToMin( $( this ).val() );

		if ( zone && picked !== null ) {
			state.pause[ zone.sid ] = picked;
			page.find( ".csm-pause-label" ).text( main.hhmm( picked ) );
		}
	} );

	page.on( "change", ".csm-start", function() {
		main.setStartPage( $( this ).is( ":checked" ) );
	} );

	page.on( "click", ".csm-link-setup", function() {
		OSApp.UIDom.changePage( "#cropsteering" );
		return false;
	} );

	page.on( "click", ".csm-link-home", function() {
		OSApp.UIDom.changePage( "#sprinklers" );
		return false;
	} );
};

OSApp.CropSteeringMain.displayPage = function() {
	var _ = OSApp.Language._,
		main = OSApp.CropSteeringMain,
		state = main._state,
		page = $( "<div data-role='page' id='" + main.PAGE_ID + "' class='irx-page csm-page'>" +
				"<div class='ui-content' role='main'><div class='irx-body csm'></div></div>" +
			"</div>" );

	OSApp.IrrigationExt.stopTimer();

	state.trace = null;
	state.hint = "";
	state.busy = false;
	state.pause = {};

	OSApp.UIDom.changeHeader( {
		title: _( "Crop Steering" ),
		leftBtn: {
			icon: "bullets",
			on: function() {
				OSApp.uiState.openPanel();
				return false;
			}
		},
		rightBtn: {
			icon: "gear",
			on: function() {
				OSApp.UIDom.changePage( "#cropsteering" );
				return false;
			}
		}
	} );

	main.bindEvents( page );

	page.one( "pagehide", function() {
		OSApp.IrrigationExt.stopTimer();
		state.seq++;
		state.data = null;
		page.detach();
	} );

	$( "#" + main.PAGE_ID ).remove();
	$.mobile.pageContainer.append( page );
	$.mobile.pageContainer.pagecontainer( "change", page );

	// Refresh only while the page is on screen and nobody is typing or confirming
	OSApp.IrrigationExt._timer = setInterval( function() {
		if ( page.hasClass( "ui-page-active" ) && !document.hidden && !state.busy &&
			!$( ".ui-popup-active" ).length && !page.find( ".csm-pause-time" ).is( ":focus" ) ) {
			main.refresh( page, false );
		}
	}, main.REFRESH_MS );

	if ( state.data ) {

		// Handed over by goStart(): show it right away
		main.render( page );
	} else {
		$.mobile.loading( "show" );
	}
	OSApp.IrrigationExt.loadSensors().then( function() {
		main.refresh( page, true );
	} );
};
