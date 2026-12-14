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

// Start page for several main functions (#overview): one compact section per
// selected function, in the order set on the setup page (functions-setup.js).
// Each section links to the full page of its function. With a single function
// selected this page is not used: the start goes straight to that function.

var OSApp = OSApp || {};
OSApp.StartPage = OSApp.StartPage || {};

OSApp.StartPage.PAGE_ID = "overview";
OSApp.StartPage.REFRESH_MS = 15000;

OSApp.StartPage._state = { cg: null, wb: null, failed: {}, seq: 0, timer: null };

// ============================================================================
// Pure helpers (covered by test/tests/main_functions_checks.js)
// ============================================================================

// Bar of a water balance zone: depletion and threshold in % of the available
// water, and the state ("irx-ok", "irx-due", "irx-bad") as on the full page
OSApp.StartPage.wbBar = function( zone ) {
	var taw = Number( zone.taw ) || 0,
		d = Number( zone.d ) || 0,
		raw = Number( zone.raw ) || 0,
		due = d >= raw;

	return {
		fill: taw > 0 ? Math.max( 0, Math.min( 100, d / taw * 100 ) ) : 0,
		mark: taw > 0 ? Math.max( 0, Math.min( 100, raw / taw * 100 ) ) : 0,
		due: due,
		state: d >= taw && taw > 0 ? "irx-bad" : ( due ? "irx-due" : "irx-ok" )
	};
};

// The sensors that are marked to be shown
OSApp.StartPage.shownSensors = function( sensors ) {
	return ( Array.isArray( sensors ) ? sensors : [] ).filter( function( sensor ) {
		return !!sensor && !!sensor.show && sensor.enable !== 0;
	} );
};

// Stations that are on right now: [ { sid, remaining, pid } ]. status: one flag
// per station, ps: [ pid, remaining, start ] per station, masters: station numbers (1-based).
OSApp.StartPage.runningStations = function( status, ps, masters ) {
	var out = [],
		i;

	status = Array.isArray( status ) ? status : [];
	masters = masters || [];
	for ( i = 0; i < status.length; i++ ) {
		if ( status[ i ] && masters.indexOf( i + 1 ) === -1 ) {
			out.push( {
				sid: i,
				pid: ps && ps[ i ] ? ps[ i ][ 0 ] : 0,
				remaining: ps && ps[ i ] ? Math.max( 0, Number( ps[ i ][ 1 ] ) || 0 ) : 0
			} );
		}
	}
	return out;
};

// ============================================================================
// Sections
// ============================================================================

OSApp.StartPage.sectionHtml = function( id, body ) {
	var mf = OSApp.MainFunctions,
		entry = mf.entry( id );

	return "<section class='csm-card mfs-sec mfs-" + id + "' data-id='" + id + "'>" +
		"<div class='csm-head mfs-head'><h2>" + mf.title( id ) + "</h2>" +
			"<a href='#' class='mfs-open' data-hash='" + entry.hash + "'>" + OSApp.Language._( "Open" ) +
			"<svg width='16' height='16' viewBox='0 0 24 24' aria-hidden='true'><path d='M9 6l6 6-6 6'/></svg></a></div>" +
		body + "</section>";
};

OSApp.StartPage.fact = function( label, value ) {
	return "<span><small>" + label + "</small><b>" + value + "</b></span>";
};

OSApp.StartPage.emptyText = function( text ) {
	return "<p class='csm-text mfs-empty'>" + text + "</p>";
};

OSApp.StartPage.csHtml = function() {
	var _ = OSApp.Language._,
		sp = OSApp.StartPage,
		main = OSApp.CropSteeringMain,
		ext = OSApp.IrrigationExt,
		data = sp._state.cg,
		phases = [ _( "Dryback" ), _( "P1 Saturation" ), _( "P2 Maintenance" ) ],
		zones = data && Array.isArray( data.zones ) ? data.zones : [],
		html = "",
		now, i, zone, phase, valid, dot;

	if ( !data ) {
		return sp.emptyText( sp._state.failed.cg ? _( "The controller did not answer." ) : _( "Loading ..." ) );
	}
	if ( !data.en ) {
		return sp.emptyText( _( "Crop steering is switched off. No shots are given." ) );
	}
	if ( !zones.length ) {
		return sp.emptyText( _( "No tables yet. Add a station with a substrate moisture sensor in the setup." ) );
	}

	now = main.now();
	for ( i = 0; i < zones.length; i++ ) {
		zone = zones[ i ];
		phase = parseInt( zone.ph, 10 ) || 0;
		valid = typeof zone.ok === "undefined" ? true : !!zone.ok;
		dot = !valid ? "csm-dot-bad" : ( zone.pau ? "csm-dot-paused" : "csm-dot-ok" );

		html += "<a href='#' class='mfs-row mfs-cs-row' data-sid='" + zone.sid + "'>" +
			"<div class='mfs-row-top'><i class='csm-dot " + dot + "'></i><b class='mfs-name'>" + ext.stationName( zone.sid ) + "</b>" +
				"<span class='csm-pill csm-ph" + phase + "'>" + ( phases[ phase ] || phases[ 0 ] ) + "</span></div>" +
			"<div class='mfs-facts'>" +
				sp.fact( "VWC", valid ? main.pct( zone.vwc ) : "-- %" ) +
				sp.fact( _( "Shots" ), ( parseInt( zone.n, 10 ) || 0 ) + ( zone.max ? " / " + zone.max : "" ) ) +
				sp.fact( _( "Next shot" ), main.nextText( zone, now ) ) +
			"</div>" +
			( zone.pau ? "<div class='mfs-note'>" + _( "Paused until" ) + " " + main.epochText( zone.pau, now.day ) + "</div>" : "" ) +
			( !valid ? "<div class='mfs-note mfs-bad'>" + _( "No valid reading." ) + "</div>" : "" ) +
			"</a>";
	}
	return html;
};

OSApp.StartPage.wbHtml = function() {
	var _ = OSApp.Language._,
		sp = OSApp.StartPage,
		ext = OSApp.IrrigationExt,
		data = sp._state.wb,
		zones = data && Array.isArray( data.zones ) ? data.zones : [],
		html = "",
		i, zone, bar;

	if ( !data ) {
		return sp.emptyText( sp._state.failed.wb ? _( "The controller did not answer." ) : _( "Loading ..." ) );
	}
	if ( !data.en ) {
		return sp.emptyText( _( "The water balance is switched off. Programs run with their normal weather adjustment." ) );
	}
	if ( !zones.length ) {
		return sp.emptyText( _( "No zones yet. Add the stations the water balance should manage." ) );
	}

	for ( i = 0; i < zones.length; i++ ) {
		zone = zones[ i ];
		bar = sp.wbBar( zone );

		html += "<a href='#' class='mfs-row mfs-wb-row'>" +
			"<div class='mfs-row-top'><b class='mfs-name'>" + ext.stationName( zone.sid ) + "</b>" +
				"<span class='irx-badge " + bar.state + "'>" + ( bar.due ? _( "Irrigation due" ) : _( "Enough water" ) ) + "</span></div>" +
			"<div class='irx-bar " + bar.state + "'>" +
				"<div class='irx-bar-fill' style='width:" + bar.fill.toFixed( 1 ) + "%'></div>" +
				"<div class='irx-bar-mark' style='left:" + bar.mark.toFixed( 1 ) + "%'></div>" +
			"</div>" +
			"<div class='mfs-facts'>" +
				sp.fact( _( "Depletion" ), ext.num( zone.d, 1 ) + " mm" ) +
				sp.fact( _( "Threshold" ), ext.num( zone.raw, 1 ) + " mm" ) +
				sp.fact( _( "Next run time" ), zone.pr && zone.rt > 0 ? ext.formatDuration( zone.rt ) : "–" ) +
			"</div>" +
			"</a>";
	}
	return html;
};

OSApp.StartPage.classicHtml = function() {
	var _ = OSApp.Language._,
		sp = OSApp.StartPage,
		controller = OSApp.currentSession.controller || {},
		settings = controller.settings || {},
		options = controller.options || {},
		programs = controller.programs && Array.isArray( controller.programs.pd ) ? controller.programs.pd : [],
		running = sp.runningStations( controller.status, settings.ps, [ options.mas, options.mas2 ] ),
		enabled = 0,
		html = "",
		i, name;

	if ( settings.en === 0 ) {
		html += "<div class='mfs-note mfs-bad'>" + _( "The controller is disabled: programs do not run." ) + "</div>";
	}
	if ( settings.rd ) {
		html += "<div class='mfs-note'>" + _( "Rain delay until" ) + " " + OSApp.Dates.dateToString( new Date( settings.rdst * 1000 ) ) + "</div>";
	}
	if ( OSApp.StationQueue.isPaused() ) {
		html += "<div class='mfs-note'>" + _( "Station runs are paused." ) + "</div>";
	}

	for ( i = 0; i < running.length; i++ ) {
		name = OSApp.Programs.pidToName( running[ i ].pid );
		html += "<div class='mfs-row mfs-run-row'>" +
			"<div class='mfs-row-top'><i class='csm-dot csm-dot-ok'></i><b class='mfs-name'>" + OSApp.IrrigationExt.stationName( running[ i ].sid ) + "</b>" +
				"<span class='mfs-time'>" + ( running[ i ].remaining > 0 ? OSApp.Dates.sec2hms( running[ i ].remaining ) : _( "running" ) ) + "</span></div>" +
			"<div class='csm-sub'>" + OSApp.IrrigationExt.esc( name ) + ( running[ i ].remaining > 0 ? " · " + _( "remaining" ) : "" ) + "</div>" +
			"</div>";
	}
	if ( !running.length ) {
		html += sp.emptyText( _( "No station is running." ) );
	}

	for ( i = 0; i < programs.length; i++ ) {
		if ( programs[ i ] && ( programs[ i ][ 0 ] & 1 ) ) {
			enabled++;
		}
	}

	html += "<div class='mfs-facts'>" +
		sp.fact( _( "Stations on" ), String( running.length ) ) +
		sp.fact( _( "Waiting" ), String( Math.max( 0, ( parseInt( settings.nq, 10 ) || 0 ) - running.length ) ) ) +
		sp.fact( _( "Programs" ), enabled + " / " + programs.length ) +
		"</div>";

	return html;
};

OSApp.StartPage.sensorsHtml = function() {
	var _ = OSApp.Language._,
		sp = OSApp.StartPage,
		ext = OSApp.IrrigationExt,
		sensors = sp.shownSensors( ext.getSensors() ),
		html = "",
		i, sensor, valid;

	if ( !sensors.length ) {
		return sp.emptyText( ext.getSensors().length ? _( "No sensor is marked to be shown." ) : _( "No sensors yet." ) );
	}

	for ( i = 0; i < sensors.length; i++ ) {
		sensor = sensors[ i ];
		valid = !!sensor.data_ok;
		html += "<div class='mfs-tile" + ( valid ? "" : " mfs-stale" ) + "'>" +
			"<small>" + ext.esc( sensor.name ) + "</small>" +
			"<b>" + ( valid ? ext.num( sensor.data, 1 ) : "--" ) + ( sensor.unit ? " " + ext.esc( sensor.unit ) : "" ) + "</b>" +
			"</div>";
	}
	return "<div class='mfs-tiles'>" + html + "</div>";
};

OSApp.StartPage.render = function( page ) {
	var _ = OSApp.Language._,
		sp = OSApp.StartPage,
		mf = OSApp.MainFunctions,
		selection = mf.selection(),
		builders = { classic: sp.classicHtml, cs: sp.csHtml, wb: sp.wbHtml, sensors: sp.sensorsHtml },
		html = "";

	selection.forEach( function( id ) {
		if ( builders[ id ] ) {
			html += sp.sectionHtml( id, builders[ id ]() );
		}
	} );

	html += "<a href='#' class='csm-link mfs-setup'>" + _( "Set up main functions" ) + "</a>";
	page.find( ".irx-body" ).html( html );
};

// ============================================================================
// Loading
// ============================================================================

OSApp.StartPage.refresh = function( page ) {
	var sp = OSApp.StartPage,
		state = sp._state,
		ext = OSApp.IrrigationExt,
		selection = OSApp.MainFunctions.selection(),
		seq = ++state.seq,
		take = function( key ) {
			ext.request( key ).then( function( data ) {
				if ( seq !== state.seq ) {
					return;
				}
				state[ key ] = data;
				state.failed[ key ] = false;
				sp.render( page );
			}, function() {
				if ( seq !== state.seq ) {
					return;
				}
				state.failed[ key ] = true;
				sp.render( page );
			} );
		};

	if ( selection.indexOf( "cs" ) !== -1 ) {
		take( "cg" );
	}
	if ( selection.indexOf( "wb" ) !== -1 ) {
		take( "wb" );
	}
	if ( selection.indexOf( "sensors" ) !== -1 && OSApp.Analog && OSApp.Analog.checkAnalogSensorAvail() ) {
		OSApp.Analog.updateAnalogSensor().always( function() {
			if ( seq === state.seq ) {
				sp.render( page );
			}
		} );
	}
};

OSApp.StartPage.stopTimer = function() {
	var state = OSApp.StartPage._state;

	if ( state.timer ) {
		clearInterval( state.timer );
		state.timer = null;
	}
};

OSApp.StartPage.bindEvents = function( page ) {
	var sp = OSApp.StartPage;

	page.on( "click", ".mfs-open", function() {
		OSApp.UIDom.changePage( $( this ).data( "hash" ) );
		return false;
	} );

	page.on( "click", ".mfs-cs-row", function() {
		var main = OSApp.CropSteeringMain;

		// Open the full page with this table and what is already known
		main._state.sid = parseInt( $( this ).data( "sid" ), 10 );
		main._state.data = sp._state.cg;
		OSApp.UIDom.changePage( "#cropsteering-main" );
		return false;
	} );

	page.on( "click", ".mfs-wb-row", function() {
		OSApp.UIDom.changePage( "#waterbalance" );
		return false;
	} );

	page.on( "click", ".mfs-tile", function() {
		OSApp.UIDom.changePage( "#analogsensorconfig" );
		return false;
	} );

	page.on( "click", ".mfs-run-row", function() {
		OSApp.UIDom.changePage( "#sprinklers" );
		return false;
	} );

	page.on( "click", ".mfs-setup", function() {
		OSApp.UIDom.changePage( "#mainfunctions" );
		return false;
	} );
};

OSApp.StartPage.displayPage = function( firstLoad ) {
	var sp = OSApp.StartPage,
		state = sp._state,
		page = $( "<div data-role='page' id='" + sp.PAGE_ID + "' class='irx-page mfs-page'>" +
				"<div class='ui-content' role='main'><div class='irx-body csm mfs'></div></div>" +
			"</div>" ),
		onData = function() {
			if ( page.hasClass( "ui-page-active" ) ) {
				sp.render( page );
			}
		};

	OSApp.IrrigationExt.stopTimer();
	sp.stopTimer();

	OSApp.UIDom.changeHeader( {
		class: "logo",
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
				OSApp.UIDom.changePage( "#mainfunctions" );
				return false;
			}
		},
		animate: !firstLoad
	} );

	sp.bindEvents( page );

	// The station data arrives with the status poll of the app
	$( "html" ).on( "datarefresh", onData );

	page.one( "pagehide", function() {
		sp.stopTimer();
		state.seq++;
		$( "html" ).off( "datarefresh", onData );
		page.detach();
	} );

	$( "#" + sp.PAGE_ID ).remove();
	$.mobile.pageContainer.append( page );
	$.mobile.pageContainer.pagecontainer( "change", page );

	// Refresh only while the page is on screen
	state.timer = setInterval( function() {
		if ( page.hasClass( "ui-page-active" ) && !document.hidden && !$( ".ui-popup-active" ).length ) {
			sp.refresh( page );
		}
	}, sp.REFRESH_MS );

	sp.render( page );
	OSApp.IrrigationExt.loadSensors().then( function() {
		sp.refresh( page );
	} );
};
