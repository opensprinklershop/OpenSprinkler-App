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

// Main functions of the system: the classic zones and programs, crop steering,
// the water balance and the sensors. The user picks the ones in use on the
// setup page (#mainfunctions); the choice decides what the side menu offers
// and what the start page shows (see functions-start.js for the overview).
//
// The choice is kept on the controller in the app config store (/ap, /au,
// key "mf") so that it is the same on every device. A controller without that
// store keeps it in this app only. A copy in OSApp.Storage per controller lets
// the app start without waiting for the network.

var OSApp = OSApp || {};
OSApp.MainFunctions = OSApp.MainFunctions || {};

OSApp.MainFunctions.PAGE_ID = "mainfunctions";
OSApp.MainFunctions.OVERVIEW_HASH = "#overview";
OSApp.MainFunctions.CONFIG_KEY = "mf";
OSApp.MainFunctions.CACHE_KEY = "mainFunctions";
OSApp.MainFunctions.VERSION = 1;
OSApp.MainFunctions.LOAD_TIMEOUT = 5000;

// The registry: add a function here (and its texts in title()/description(),
// its state in statusText() and its section in functions-start.js).
//   hash      full page of the function
//   setup     page where it is set up on the controller
//   endpoint  section that carries the "en" switch on the controller
OSApp.MainFunctions.REGISTRY = [
	{ id: "classic", hash: "#sprinklers" },
	{ id: "cs", hash: "#cropsteering-main", setup: "#cropsteering", endpoint: "cg" },
	{ id: "wb", hash: "#waterbalance", setup: "#waterbalance", endpoint: "wb" },
	{ id: "sensors", hash: "#analogsensorconfig" }
];

// On a first load these hashes lead to the start page
OSApp.MainFunctions.START_HASHES = [ "", "#", "#sprinklers", "#loadingPage", "#start" ];

// Pages of this group that are opened again after a reload (the others are in OSApp.UIDom.goHome)
OSApp.MainFunctions.DEEP_LINKS = [ "#overview", "#mainfunctions", "#cropsteering-main", "#cropsteering", "#waterbalance" ];

OSApp.MainFunctions._state = {
	key: null,			// controller the state belongs to
	loaded: false,
	loading: null,
	stored: null,		// saved selection, null when nothing is saved
	effective: [ "classic" ],
	direct: true,		// start with the station page (zones, programs and sensors) instead of the overview
	local: false,		// true: the controller has no store, the selection lives in this app
	storeFailed: false,	// true: the store did not answer this time
	incomplete: false,	// true: a section did not answer, what the controller supports is not known
	supported: { classic: true, cs: false, wb: false, sensors: false, irx: false },
	programsOff: [],	// programs switched off with the classic view: [ { i: index, n: name } ]
	info: { cg: null, wb: null }
};

// ============================================================================
// Pure helpers (covered by test/tests/main_functions_checks.js)
// ============================================================================

OSApp.MainFunctions.ids = function() {
	return OSApp.MainFunctions.REGISTRY.map( function( entry ) {
		return entry.id;
	} );
};

OSApp.MainFunctions.entry = function( id ) {
	var registry = OSApp.MainFunctions.REGISTRY,
		i;

	for ( i = 0; i < registry.length; i++ ) {
		if ( registry[ i ].id === id ) {
			return registry[ i ];
		}
	}
	return null;
};

// A clean selection: known ids only, each once, in the given order. With
// "supported" the functions the controller does not have are left out.
OSApp.MainFunctions.normalize = function( selection, supported ) {
	var out = [],
		i, id;

	if ( !Array.isArray( selection ) ) {
		return out;
	}
	for ( i = 0; i < selection.length; i++ ) {
		id = selection[ i ];
		if ( typeof id === "string" && OSApp.MainFunctions.entry( id ) && out.indexOf( id ) === -1 && ( !supported || supported[ id ] ) ) {
			out.push( id );
		}
	}
	return out;
};

// The selection that applies as long as nothing is saved, for instance after an
// upgrade from a firmware without main functions. info:
// { supported, csOn, csZones, wbOn, legacyCsStart }
OSApp.MainFunctions.suggest = function( info ) {
	var supported = info.supported || {},
		out = [ "classic" ];

	// Sensors come with the station page, as they did before there were main functions
	if ( supported.sensors ) {
		out.push( "sensors" );
	}
	if ( supported.cs && info.csOn && ( info.csZones > 0 || info.legacyCsStart ) ) {

		// The former "crop steering as start page" option puts it on top
		if ( info.legacyCsStart ) {
			out.unshift( "cs" );
		} else {
			out.push( "cs" );
		}
	}
	if ( supported.wb && info.wbOn ) {
		out.push( "wb" );
	}
	return out;
};

// The selection in force: the saved one as far as the controller supports it,
// otherwise the suggestion; never empty.
OSApp.MainFunctions.effective = function( stored, suggestion, supported ) {
	var out = Array.isArray( stored ) ? OSApp.MainFunctions.normalize( stored, supported ) : [];

	if ( !out.length ) {
		out = Array.isArray( stored ) ? [] : OSApp.MainFunctions.normalize( suggestion, supported );
	}
	return out.length ? out : [ "classic" ];
};

// The station page shows the sensors below the zones and programs: with both
// selected it can be the start page without the overview in front of it.
OSApp.MainFunctions.directPossible = function( selection ) {
	return Array.isArray( selection ) && selection.indexOf( "classic" ) !== -1 && selection.indexOf( "sensors" ) !== -1;
};

// The option "start directly" of a saved record ("dir" in the store, "d" in the
// local copy). As long as no selection is saved it is on. For a selection saved
// before the option existed it is on when it holds just the two functions of the
// station page; with further functions the overview stays.
OSApp.MainFunctions.directOf = function( flag, stored ) {
	if ( typeof flag !== "undefined" && flag !== null ) {
		return !!flag;
	}
	return !Array.isArray( stored ) || ( stored.length === 2 && OSApp.MainFunctions.directPossible( stored ) );
};

// Start page for a selection: one function opens its own page (the classic
// one the station list as ever), several ones the overview, unless the option
// "start directly" leads to the station page.
OSApp.MainFunctions.startHashFor = function( selection, direct ) {
	var entry;

	selection = OSApp.MainFunctions.normalize( selection );
	if ( direct && OSApp.MainFunctions.directPossible( selection ) ) {
		return "#sprinklers";
	}
	if ( selection.length > 1 ) {
		return OSApp.MainFunctions.OVERVIEW_HASH;
	}
	entry = OSApp.MainFunctions.entry( selection[ 0 ] );
	return entry ? entry.hash : "#sprinklers";
};

// What the side menu shows. Without a saved selection nothing is hidden.
OSApp.MainFunctions.menuVisibility = function( stored, effective, supported, direct ) {
	var saved = Array.isArray( stored ),
		has = function( id ) {
			return !saved || stored.indexOf( id ) !== -1;
		},
		start = OSApp.MainFunctions.startHashFor( effective, direct );

	supported = supported || {};
	return {
		setup: !!( supported.cs || supported.wb || supported.sensors ),

		// Skipped as start page, the overview stays in the menu for the functions
		// that the station page does not show
		overview: start === OSApp.MainFunctions.OVERVIEW_HASH || ( start === "#sprinklers" && effective.some( function( id ) {
			return id !== "classic" && id !== "sensors";
		} ) ),
		stations: has( "classic" ) && start !== "#sprinklers",
		programs: has( "classic" ),
		sensors: has( "sensors" ) || ( !!supported.cs && has( "cs" ) ),
		cs: !!supported.cs && has( "cs" ),
		// Crop steering and the water balance are reached from the start page (main
		// functions) and set up from their pages; the side menu keeps the crop
		// steering setup only for firmware with crop steering but without that page
		csSetup: !!supported.irx && !supported.cs
	};
};

// What a new selection means for the controller. state: { cs: { en }, wb: { en } }.
// off: deselected functions that still run, on: selected ones that are switched off.
OSApp.MainFunctions.changes = function( before, after, state ) {
	var out = { off: [], on: [] };

	OSApp.MainFunctions.REGISTRY.forEach( function( entry ) {
		var was = before.indexOf( entry.id ) !== -1,
			is = after.indexOf( entry.id ) !== -1,
			known = entry.endpoint && state && state[ entry.id ];

		// Classic view, state.classic: { running: enabled programs, restorable: switched off ones to enable again }
		if ( entry.id === "classic" ) {
			if ( state && state.classic && was && !is && state.classic.running ) {
				out.off.push( "classic" );
			} else if ( state && state.classic && !was && is && state.classic.restorable ) {
				out.on.push( "classic" );
			}
			return;
		}

		if ( !known || was === is ) {
			return;
		}
		if ( was && state[ entry.id ].en ) {
			out.off.push( entry.id );
		} else if ( is && !state[ entry.id ].en ) {
			out.on.push( entry.id );
		}
	} );
	return out;
};

// Move one id up (-1) or down (+1) in the order
OSApp.MainFunctions.move = function( order, id, delta ) {
	var out = order.slice(),
		from = out.indexOf( id ),
		to = from + delta;

	if ( from === -1 || to < 0 || to >= out.length ) {
		return out;
	}
	out.splice( from, 1 );
	out.splice( to, 0, id );
	return out;
};

// Order for the setup page: the selection first, then the rest as registered
OSApp.MainFunctions.setupOrder = function( selection ) {
	var out = OSApp.MainFunctions.normalize( selection );

	OSApp.MainFunctions.ids().forEach( function( id ) {
		if ( out.indexOf( id ) === -1 ) {
			out.push( id );
		}
	} );
	return out;
};

// ============================================================================
// State: controller key, local copy, loading and saving
// ============================================================================

// The MAC address identifies the controller whatever the site is called
OSApp.MainFunctions.controllerKey = function() {
	var session = OSApp.currentSession || {},
		settings = session.controller && session.controller.settings ? session.controller.settings : null;

	if ( settings && typeof settings.mac === "string" && settings.mac ) {
		return settings.mac.toUpperCase();
	}
	return String( session.token || session.ip || "local" );
};

OSApp.MainFunctions.readCache = function() {
	var map = null;

	try {
		map = JSON.parse( OSApp.Storage.getItemSync( OSApp.MainFunctions.CACHE_KEY ) );
	} catch {
		map = null;
	}
	return map && typeof map === "object" && !Array.isArray( map ) ? map : {};
};

// Local copy for this controller: { s: saved selection or null, e: effective,
// d: 1 to start directly with the station page, l: 1 when kept only here }
OSApp.MainFunctions.cached = function() {
	var entry = OSApp.MainFunctions.readCache()[ OSApp.MainFunctions.controllerKey() ];

	if ( !entry || typeof entry !== "object" || !Array.isArray( entry.e ) ) {
		return null;
	}
	return entry;
};

OSApp.MainFunctions.writeCache = function() {
	var state = OSApp.MainFunctions._state,
		map = OSApp.MainFunctions.readCache();

	map[ state.key ] = { s: state.stored, e: state.effective, d: state.direct ? 1 : 0, l: state.local ? 1 : 0, po: state.programsOff };
	try {
		OSApp.Storage.setItemSync( OSApp.MainFunctions.CACHE_KEY, JSON.stringify( map ) );
	} catch {

		// Without storage the next start asks the controller again
	}
};

OSApp.MainFunctions.isCurrent = function() {
	var state = OSApp.MainFunctions._state;
	return state.loaded && state.key === OSApp.MainFunctions.controllerKey();
};

// Saved selection (null: none) and the one in force, from the state or the local copy
OSApp.MainFunctions.storedSelection = function() {
	var cached;

	if ( !OSApp.MainFunctions.platformAllowed() ) {
		return null;
	}
	if ( OSApp.MainFunctions.isCurrent() ) {
		return OSApp.MainFunctions._state.stored;
	}
	cached = OSApp.MainFunctions.cached();
	return cached && Array.isArray( cached.s ) ? cached.s : null;
};

OSApp.MainFunctions.selection = function() {
	var cached;

	if ( !OSApp.MainFunctions.platformAllowed() ) {
		return [ "classic" ];
	}
	if ( OSApp.MainFunctions.isCurrent() ) {
		return OSApp.MainFunctions._state.effective;
	}
	cached = OSApp.MainFunctions.cached();
	return cached ? OSApp.MainFunctions.normalize( cached.e ) : [ "classic" ];
};

// Is the option "start directly" on?
OSApp.MainFunctions.direct = function() {
	var cached;

	if ( OSApp.MainFunctions.isCurrent() ) {
		return OSApp.MainFunctions._state.direct;
	}
	cached = OSApp.MainFunctions.cached();
	return cached ? OSApp.MainFunctions.directOf( cached.d, cached.s ) : true;
};

OSApp.MainFunctions.isSelected = function( id ) {
	return OSApp.MainFunctions.selection().indexOf( id ) !== -1;
};

// The page "home" means for this controller
OSApp.MainFunctions.startHash = function() {
	var hash;

	if ( !OSApp.currentSession || !OSApp.currentSession.controller || !OSApp.currentSession.controller.options ) {
		return "#sprinklers";
	}
	hash = OSApp.MainFunctions.startHashFor( OSApp.MainFunctions.selection(), OSApp.MainFunctions.direct() );

	// Pages the router builds only for a controller that has them
	if ( ( hash === "#waterbalance" && !OSApp.IrrigationExt.isSupported() ) ||
		( hash === "#analogsensorconfig" && !( OSApp.Analog && OSApp.Analog.checkAnalogSensorAvail() ) ) ) {
		return "#sprinklers";
	}
	return hash;
};

OSApp.MainFunctions.startId = function() {
	return OSApp.MainFunctions.startHash().substring( 1 );
};

// Main functions are for the OpenSprinkler Pro (ESP32-C5) and the OSPi: only
// the ESP8266 is excluded (ESP32 feature flag missing, hardware version below
// 40), other or unknown hardware is allowed. The ESP8266 firmware has none of
// the irrigation extensions, and there the app stays as it was: station list
// as start page, no setup, no overview.
OSApp.MainFunctions.platformAllowed = function() {
	var esp32 = !!( OSApp.Analog && OSApp.Analog.isESP32 && OSApp.Analog.isESP32() );

	return esp32 || !( OSApp.Firmware && OSApp.Firmware.isESP8266Controller && OSApp.Firmware.isESP8266Controller() );
};

OSApp.MainFunctions.NONE_SUPPORTED = { classic: true, cs: false, wb: false, sensors: false, irx: false };

OSApp.MainFunctions.supported = function() {
	if ( !OSApp.MainFunctions.platformAllowed() ) {
		return $.extend( {}, OSApp.MainFunctions.NONE_SUPPORTED );
	}

	var state = OSApp.MainFunctions._state,
		current = OSApp.MainFunctions.isCurrent(),
		irx = OSApp.IrrigationExt.isSupported() || ( current && state.supported.irx ),
		cs = OSApp.CropSteeringMain.isSupported() || ( current && state.supported.cs );

	return {
		classic: true,
		cs: !!cs,
		wb: !!irx,
		sensors: !!( OSApp.Analog && OSApp.Analog.checkAnalogSensorAvail() ),
		irx: !!irx
	};
};

// The former start page option of the crop steering page, kept per site name
OSApp.MainFunctions.legacyCsStart = function() {
	try {
		return OSApp.CropSteeringMain.isStartPage();
	} catch {
		return false;
	}
};

// Read the selection and the state of the functions from the controller.
// Always resolves; what could not be read keeps its last value.
OSApp.MainFunctions.load = function( force ) {
	var mf = OSApp.MainFunctions,
		ext = OSApp.IrrigationExt,
		state = mf._state,
		key = mf.controllerKey(),
		defer = $.Deferred(),
		got = { ap: undefined, cg: null, wb: null },
		silent = { cg: false, wb: false },
		modern = OSApp.Firmware.checkOSVersion( 240 ),
		always = function( promise, done ) {
			promise.then( done, function( reply ) {
				done( null, reply );
			} );
		},
		finish = function( csMain ) {
			var cached, stored, direct, local = false, migrate = false, kept;

			if ( mf.controllerKey() !== key ) {
				defer.resolve( state );
				return;
			}

			state.key = key;
			state.supported = !mf.platformAllowed() ? $.extend( {}, mf.NONE_SUPPORTED ) : {
				classic: true,
				cs: !!csMain,
				wb: !!( got.wb && Array.isArray( got.wb.zones ) ),
				sensors: !!( OSApp.Analog && OSApp.Analog.checkAnalogSensorAvail() ),
				irx: !!( got.wb && Array.isArray( got.wb.zones ) )
			};
			state.info = { cg: got.cg, wb: got.wb };

			cached = mf.cached();
			if ( got.ap && typeof got.ap === "object" ) {
				stored = got.ap[ mf.CONFIG_KEY ] && Array.isArray( got.ap[ mf.CONFIG_KEY ].sel ) ? mf.normalize( got.ap[ mf.CONFIG_KEY ].sel ) : null;
				state.programsOff = mf.programList( got.ap[ mf.CONFIG_KEY ] && got.ap[ mf.CONFIG_KEY ].po );
				direct = got.ap[ mf.CONFIG_KEY ] ? got.ap[ mf.CONFIG_KEY ].dir : undefined;

				// Kept in this app while the firmware had no store: hand it over now
				if ( stored === null && cached && cached.l === 1 && Array.isArray( cached.s ) ) {
					stored = mf.normalize( cached.s );
					direct = cached.d;
					migrate = true;
				}
				state.storeFailed = false;
			} else if ( got.ap === "unsupported" ) {
				local = true;
				stored = cached && cached.l === 1 && Array.isArray( cached.s ) ? mf.normalize( cached.s ) : null;
				state.programsOff = mf.programList( cached && cached.po );
				direct = cached ? cached.d : undefined;
				state.storeFailed = false;
			} else {

				// No answer: go on with what is known
				stored = cached && Array.isArray( cached.s ) ? mf.normalize( cached.s ) : null;
				local = !!( cached && cached.l === 1 );
				direct = cached ? cached.d : undefined;
				state.storeFailed = true;
			}

			state.stored = stored;
			state.local = local;

			// A section that did not answer at all says nothing about what the
			// controller can do: keep the selection that was in force
			state.incomplete = silent.cg || silent.wb;
			kept = state.incomplete && cached ? mf.normalize( Array.isArray( stored ) ? stored : cached.e ) : [];
			state.effective = kept.length ? kept : mf.effective( stored, mf.suggest( {
				supported: state.supported,
				csOn: !!( got.cg && got.cg.en ),
				csZones: got.cg && Array.isArray( got.cg.zones ) ? got.cg.zones.length : 0,
				wbOn: !!( got.wb && got.wb.en ),
				legacyCsStart: mf.legacyCsStart()
			} ), state.supported );

			// Without a saved selection the option is on; only the former "crop
			// steering as start page" still needs the overview
			state.direct = Array.isArray( stored ) ? mf.directOf( direct, stored ) : state.effective[ 0 ] === "classic";
			state.loaded = true;
			state.loading = null;
			mf.writeCache();

			if ( migrate ) {
				mf.writeStore( stored, state.direct );
			}
			mf.refreshMenu();
			defer.resolve( state );
		},
		pending = 3,
		promise,
		step = function() {
			var csMain;

			if ( --pending > 0 ) {
				return;
			}
			csMain = OSApp.CropSteeringMain.replySupports( got.cg );
			if ( got.cg && csMain === null ) {

				// No table to look at: the probe of the main page finds out
				OSApp.CropSteeringMain.probe( finish );
			} else {
				finish( csMain === true );
			}
		};

	if ( state.loading && state.key === key && !force ) {
		return state.loading;
	}
	if ( state.key !== key ) {
		state.loaded = false;
	}
	state.key = key;
	promise = defer.promise();
	state.loading = promise;

	if ( modern && OSApp.DeviceConfig && OSApp.DeviceConfig.isSupported() ) {
		always( ext.request( "ap", {}, { rawResult: true } ), function( data, reply ) {
			if ( data ) {
				got.ap = data;
			} else if ( typeof reply === "string" || ( reply && typeof reply === "object" && typeof reply.result === "number" ) ) {

				// "Page not found" in one way or the other
				got.ap = "unsupported";
			}
			step();
		} );
	} else {
		got.ap = "unsupported";
		step();
	}

	if ( modern ) {
		always( ext.request( "wb" ), function( data, reply ) {
			got.wb = data;
			silent.wb = !data && typeof reply === "undefined";
			step();
		} );
		always( ext.request( "cg" ), function( data, reply ) {
			got.cg = data;
			silent.cg = !data && typeof reply === "undefined";
			step();
		} );
	} else {
		pending -= 2;
		step();
	}

	return promise;
};

// Write the selection into the store of the controller (merged into the other keys there)
OSApp.MainFunctions.writeStore = function( selection, direct ) {
	var mf = OSApp.MainFunctions,
		partial = {};

	partial[ mf.CONFIG_KEY ] = { v: mf.VERSION, sel: selection, dir: direct ? 1 : 0, po: mf._state.programsOff };

	return OSApp.IrrigationExt.request( "au", { json: JSON.stringify( partial ) }, { rawResult: true } ).then( function( reply ) {
		var cache = OSApp.DeviceConfig ? OSApp.DeviceConfig.getCached() : null;

		// Keep the copy of the store that OSApp.DeviceConfig holds in step
		if ( cache ) {
			cache[ mf.CONFIG_KEY ] = partial[ mf.CONFIG_KEY ];
		}
		return reply;
	} );
};

// Save a selection: on the controller, or in this app when it has no store
OSApp.MainFunctions.store = function( selection, direct ) {
	var mf = OSApp.MainFunctions,
		state = mf._state,
		done = function() {
			state.stored = selection;
			state.direct = !!direct;
			state.effective = mf.effective( selection, selection, state.supported );
			mf.writeCache();

			// The old option is replaced for good
			if ( mf.legacyCsStart() ) {
				OSApp.CropSteeringMain.setStartPage( false );
			}
			mf.refreshMenu();
		};

	selection = mf.normalize( selection );

	if ( state.local ) {
		done();
		return $.Deferred().resolve().promise();
	}
	return mf.writeStore( selection, direct ).then( done );
};

// A stored list of switched off programs, cleaned: [ { i, n } ]
OSApp.MainFunctions.programList = function( list ) {
	return Array.isArray( list ) ? list.filter( function( item ) {
		return item && typeof item === "object" && Number.isInteger( item.i ) && item.i >= 0;
	} ).map( function( item ) {
		return { i: item.i, n: typeof item.n === "string" ? item.n : "" };
	} ) : [];
};

// The programs of the controller: [ { i, n, en } ]
OSApp.MainFunctions.programs = function() {
	var controller = OSApp.currentSession.controller || {},
		pd = controller.programs && Array.isArray( controller.programs.pd ) ? controller.programs.pd : [];

	return pd.map( function( program, i ) {
		var data = OSApp.Programs.readProgram( program );
		return { i: i, n: data.name || "", en: data.en ? 1 : 0 };
	} );
};

// Which of the stored programs are to be enabled again: index and name must still match
OSApp.MainFunctions.restorable = function( off, programs ) {
	return OSApp.MainFunctions.programList( off ).filter( function( item ) {
		var program = programs[ item.i ];
		return program && !program.en && ( !item.n || item.n === program.n );
	} );
};

// Switch all enabled programs off (on: false) and remember them, or enable
// the remembered ones again (on: true). Only the "en" flag of a program changes.
OSApp.MainFunctions.setPrograms = function( on ) {
	var mf = OSApp.MainFunctions,
		state = mf._state,
		programs = mf.programs(),
		list = on ? mf.restorable( state.programsOff, programs ) : programs.filter( function( program ) {
			return program.en;
		} ),
		chain = $.Deferred().resolve().promise();

	list.forEach( function( program ) {
		chain = chain.then( function() {
			return OSApp.Firmware.sendToOS( "/cp?pw=&pid=" + program.i + "&en=" + ( on ? 1 : 0 ), "json" );
		} );
	} );

	return chain.then( function() {
		state.programsOff = on ? [] : list.map( function( program ) {
			return { i: program.i, n: program.n };
		} );

		var defer = $.Deferred();
		OSApp.Sites.updateController( function() {
			defer.resolve( list.length );
		}, function() {
			defer.resolve( list.length );
		} );
		return defer.promise();
	} );
};

// Switch crop steering or the water balance on or off on the controller: the
// configuration is read and written back as it is, only "en" changes.
OSApp.MainFunctions.setEnabled = function( id, on ) {
	if ( id === "classic" ) {
		return OSApp.MainFunctions.setPrograms( on );
	}

	var ext = OSApp.IrrigationExt,
		state = OSApp.MainFunctions._state,
		entry = OSApp.MainFunctions.entry( id ),
		endpoint = entry.endpoint;

	return ext.request( endpoint ).then( function( data ) {
		var config = endpoint === "cg" ? ext.cgConfig( data ) : ext.wbConfig( data );

		config.en = on ? 1 : 0;
		return ext.save( endpoint, config, endpoint === "cg" ? ext.CG_ZONE_DEFAULTS : ext.WB_ZONE_DEFAULTS );
	} ).then( function( data ) {
		state.info[ endpoint ] = data;
		return data;
	} );
};

// ============================================================================
// Start page and side menu
// ============================================================================

// Called once a controller is connected (instead of going home right away).
// A known controller starts from the local copy; a new one is asked first and
// gets the station list when it does not answer within a few seconds.
OSApp.MainFunctions.goStart = function( firstLoad ) {
	var mf = OSApp.MainFunctions,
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
		},
		open = function() {
			if ( done ) {
				return;
			}
			if ( ( hash === "#cropsteering" || hash === "#waterbalance" ) && !OSApp.IrrigationExt.isSupported() ) {
				home();
				return;
			}
			done = true;
			clearTimeout( timer );
			OSApp.UIDom.changePage( hash, {
				"firstLoad": true,
				"OSApp.UIDom.showLoading": false,
				"transition": "none"
			} );
		};

	// A page of this group asked for by the address: the router needs the
	// feature probes to be through before it builds some of them
	if ( firstLoad && mf.DEEP_LINKS.indexOf( hash ) !== -1 ) {
		timer = setTimeout( home, mf.LOAD_TIMEOUT );
		mf.load().then( function() {
			mf.whenProbed( open );
		} );
		return;
	}

	// Any other deep link is up to OSApp.UIDom.goHome()
	if ( firstLoad && mf.START_HASHES.indexOf( hash ) === -1 ) {
		mf.load();
		OSApp.UIDom.goHome( firstLoad );
		return;
	}

	if ( mf.cached() ) {
		mf.load();

		// The water balance page as start page needs its feature probe first
		if ( mf.startHashFor( mf.selection(), mf.direct() ) === "#waterbalance" ) {
			timer = setTimeout( home, mf.LOAD_TIMEOUT );
			mf.whenProbed( home );
		} else {
			OSApp.UIDom.goHome( firstLoad );
		}
		return;
	}

	timer = setTimeout( home, mf.LOAD_TIMEOUT );
	mf.load().then( home );
};

// Call back once the probe of the irrigation extensions is settled (at most 5 s)
OSApp.MainFunctions.whenProbed = function( callback ) {
	var ext = OSApp.IrrigationExt,
		tries = 0,
		wait = function() {
			if ( ( ext._probeKey === ext.sessionKey() && ext._supported !== null ) || tries++ >= 50 ) {
				callback();
				return;
			}
			setTimeout( wait, 100 );
		};

	ext.probe();
	wait();
};

// Hide the entries of functions that are not selected and show our own ones.
// The feature probes show their entries first; this only takes away.
OSApp.MainFunctions.applyMenu = function( panel ) {
	var mf = OSApp.MainFunctions,
		visible = mf.menuVisibility( mf.storedSelection(), mf.selection(), mf.supported(), mf.direct() ),
		toggle = function( items, show ) {
			if ( show ) {
				items.removeClass( "hidden" ).css( "display", "" );
			} else {
				items.addClass( "hidden" );
			}
		};

	toggle( panel.find( ".mf-menu-setup" ), visible.setup );
	toggle( panel.find( ".mf-menu-overview" ), visible.overview );
	toggle( panel.find( ".mf-menu-stations" ), visible.stations );

	if ( !visible.cs ) {
		panel.find( ".csm-menu" ).addClass( "hidden" );
	}
	if ( !visible.csSetup ) {
		panel.find( "a[href='#cropsteering']" ).closest( "li" ).addClass( "hidden" );
	}
};

// The menu behind the footer button: programs and sensors only with their main functions
OSApp.MainFunctions.applyHomeMenu = function( popup ) {
	var mf = OSApp.MainFunctions,
		visible = mf.menuVisibility( mf.storedSelection(), mf.selection(), mf.supported(), mf.direct() ),
		hide = function( hrefs ) {
			hrefs.forEach( function( href ) {
				popup.find( "a[href='" + href + "']" ).closest( "li, .ui-block-a" ).remove();
			} );
		};

	if ( !visible.programs ) {
		hide( [ "#preview", "#runonce", "#programs", "#show-hidden" ] );
	}
	if ( !visible.sensors ) {
		hide( [ "#sensor-logs", "#analogsensorconfig", "#analogsensorchart" ] );
	}
};

OSApp.MainFunctions.updateMenu = function( panel, listview ) {
	OSApp.MainFunctions.applyMenu( panel );
	if ( listview && listview.length && listview.data( "mobile-listview" ) ) {
		listview.listview( "refresh" );
	}
};

// Bring the side menu in line after the selection changed
OSApp.MainFunctions.refreshMenu = function() {
	var panel = $( "#sprinklers-settings" ),
		listview = panel.find( "ul[data-role='listview']" ),
		show = function( items, on ) {
			if ( on ) {
				items.removeClass( "hidden" ).css( "display", "" );
			}
		};

	if ( !panel.length ) {
		return;
	}

	// A function that was selected again gets its entries back
	show( panel.find( ".irrig-ext-menu" ), OSApp.IrrigationExt.isSupported() );
	show( panel.find( ".csm-menu" ), OSApp.CropSteeringMain.isSupported() );
	OSApp.MainFunctions.updateMenu( panel, listview );
};

// ============================================================================
// Texts
// ============================================================================

OSApp.MainFunctions.title = function( id ) {
	var _ = OSApp.Language._;

	return {
		classic: _( "Zones and Programs" ),
		cs: _( "Crop Steering" ),
		wb: _( "Water Balance" ),
		sensors: _( "Sensors and Monitoring" )
	}[ id ] || id;
};

OSApp.MainFunctions.description = function( id ) {
	var _ = OSApp.Language._;

	return {
		classic: _( "The classic view: stations with their run times, programs by schedule, manual runs." ),
		cs: _( "Irrigation by substrate moisture: tables with phases, shots and dryback." ),
		wb: _( "Run times by the water balance of the soil: evaporation, rain and irrigation per zone." ),
		sensors: _( "Readings of the sensors that are marked to be shown." )
	}[ id ] || "";
};

OSApp.MainFunctions.note = function( id ) {
	var _ = OSApp.Language._;

	return {
		classic: _( "Switching this off hides the station list and the programs from the start page and the menu. On request all programs are disabled; switched on again, they can be enabled again." ),
		sensors: _( "Display only: nothing is switched on the controller." )
	}[ id ] || "";
};

// One line about the state of a function on the controller: { text, cls }
OSApp.MainFunctions.statusText = function( id ) {
	var _ = OSApp.Language._,
		state = OSApp.MainFunctions._state,
		entry = OSApp.MainFunctions.entry( id ),
		controller = OSApp.currentSession.controller || {},
		count = function( n, one, many ) {
			return n + " " + ( n === 1 ? one : many );
		},
		data, zones, sensors, shown;

	if ( !state.supported[ id ] ) {
		return { text: _( "Not supported by this controller firmware" ), cls: "mf-st-none" };
	}

	if ( id === "classic" ) {
		zones = controller.stations && controller.stations.snames ? controller.stations.snames.length : 0;
		data = controller.programs && controller.programs.pd ? controller.programs.pd.length : 0;
		return {
			text: count( zones, _( "station" ), _( "stations" ) ) + ", " + count( data, _( "program" ), _( "programs" ) ) +
				( controller.settings && controller.settings.en === 0 ? " · " + _( "controller disabled" ) : "" ),
			cls: controller.settings && controller.settings.en === 0 ? "mf-st-off" : "mf-st-on"
		};
	}

	if ( id === "sensors" ) {
		sensors = OSApp.IrrigationExt.getSensors();
		shown = sensors.filter( function( sensor ) {
			return !!sensor.show;
		} ).length;
		return { text: count( sensors.length, _( "sensor" ), _( "sensors" ) ) + ", " + shown + " " + _( "shown" ), cls: "mf-st-on" };
	}

	data = state.info[ entry.endpoint ];
	if ( !data ) {
		return { text: _( "State unknown: the controller did not answer" ), cls: "mf-st-none" };
	}
	zones = Array.isArray( data.zones ) ? data.zones.length : 0;
	zones = id === "cs" ? count( zones, _( "table" ), _( "tables" ) ) : count( zones, _( "zone" ), _( "zones" ) );

	return data.en ?
		{ text: _( "Switched on" ) + ", " + zones, cls: "mf-st-on" } :
		{ text: _( "Switched off on the controller" ) + " (" + zones + ")", cls: "mf-st-off" };
};

// ============================================================================
// Setup page (#mainfunctions)
// ============================================================================

// Question with several answers; resolves with the value of the button, "cancel" when closed
OSApp.MainFunctions.ask = function( opt ) {
	var defer = $.Deferred(),
		answer = "cancel",
		buttons = "",
		i, popup;

	for ( i = 0; i < opt.buttons.length; i++ ) {
		buttons += "<a href='#' class='ui-btn ui-corner-all ui-shadow " + ( opt.buttons[ i ].cls || "" ) + "' data-value='" + opt.buttons[ i ].value + "'>" + opt.buttons[ i ].text + "</a>";
	}

	$( "#mfAsk" ).popup( "destroy" ).remove();
	popup = $( "<div data-role='popup' data-theme='a' id='mfAsk' class='mf-ask'>" +
			"<h3 class='center'>" + opt.title + "</h3>" +
			"<p>" + opt.text + "</p>" + buttons +
		"</div>" );

	popup.on( "click", "a[data-value]", function() {
		answer = String( $( this ).data( "value" ) );
		popup.popup( "close" );
		return false;
	} );
	popup.one( "popupafterclose", function() {

		// Let jQuery Mobile finish closing before the next popup opens
		setTimeout( function() {
			defer.resolve( answer );
		}, 150 );
	} );

	OSApp.UIDom.openPopup( popup );
	return defer.promise();
};

OSApp.MainFunctions.question = function( id, on ) {
	var _ = OSApp.Language._,
		state = OSApp.MainFunctions._state,
		data = ( OSApp.MainFunctions.entry( id ).endpoint && state.info[ OSApp.MainFunctions.entry( id ).endpoint ] ) || {},
		empty = !Array.isArray( data.zones ) || !data.zones.length,
		texts;

	if ( id === "classic" ) {
		if ( !on ) {
			return {
				title: _( "Disable all programs?" ),
				text: _( "Enabled programs: %s. Disabled, they no longer run by schedule. When the zones and programs are selected again, they can be enabled again." )
					.replace( "%s", OSApp.MainFunctions.programs().filter( function( p ) {
						return p.en;
					} ).length ),
				buttons: [
					{ value: "do", text: _( "Disable programs" ), cls: "ui-btn-b" },
					{ value: "skip", text: _( "Hide only" ) },
					{ value: "cancel", text: _( "Cancel" ) }
				]
			};
		}
		return {
			title: _( "Enable the programs again?" ),
			text: _( "Programs disabled when the zones and programs were deselected: %s." )
				.replace( "%s", OSApp.MainFunctions.restorable( state.programsOff, OSApp.MainFunctions.programs() ).map( function( p ) {
					return p.n ? OSApp.Utils.htmlEscape( p.n ) : _( "Program" ) + " " + ( p.i + 1 );
				} ).join( ", " ) ),
			buttons: [
				{ value: "do", text: _( "Enable programs" ), cls: "ui-btn-b" },
				{ value: "skip", text: _( "Leave them disabled" ) },
				{ value: "cancel", text: _( "Cancel" ) }
			]
		};
	}

	if ( !on ) {
		texts = id === "cs" ? {
			title: _( "Switch crop steering off on the controller?" ),
			text: _( "There will be no automatic shots any more. The settings of the tables are kept." )
		} : {
			title: _( "Switch the water balance off on the controller?" ),
			text: _( "Programs then run with their normal weather adjustment again. The settings of the zones are kept." )
		};
		texts.buttons = [
			{ value: "do", text: _( "Switch off" ), cls: "ui-btn-b" },
			{ value: "skip", text: _( "Hide only" ) },
			{ value: "cancel", text: _( "Cancel" ) }
		];
		return texts;
	}

	texts = id === "cs" ? {
		title: _( "Crop steering is switched off on the controller" ),
		text: empty ? _( "No table is set up yet. You can switch it on now and add the tables in the setup afterwards." ) :
			_( "Switch it on now? The tables that are set up get their shots again." )
	} : {
		title: _( "The water balance is switched off on the controller" ),
		text: empty ? _( "No zone is set up yet. You can switch it on now and add the zones in the setup afterwards." ) :
			_( "Switch it on now? The zones that are set up are adjusted again." )
	};
	texts.buttons = [
		{ value: "do", text: _( "Switch on" ), cls: "ui-btn-b" },
		{ value: "skip", text: _( "Leave it off" ) },
		{ value: "cancel", text: _( "Cancel" ) }
	];
	return texts;
};

OSApp.MainFunctions.cardHtml = function( id, checked, index, total ) {
	var _ = OSApp.Language._,
		mf = OSApp.MainFunctions,
		state = mf._state,
		entry = mf.entry( id ),
		supported = !!state.supported[ id ],
		status = mf.statusText( id ),
		note = mf.note( id ),
		arrow = function( cls, label, path, disabled ) {
			return "<a href='#' class='mf-move " + cls + ( disabled ? " mf-disabled" : "" ) + "' role='button' aria-label='" + label + "' title='" + label + "'" +
				( disabled ? " aria-disabled='true'" : "" ) + ">" +
				"<svg width='18' height='18' viewBox='0 0 24 24' aria-hidden='true'><path d='" + path + "'/></svg></a>";
		};

	return "<section class='csm-card mf-card" + ( supported ? "" : " mf-unsupported" ) + ( checked ? " mf-on" : "" ) + "' data-id='" + id + "'>" +
		"<div class='mf-top'>" +
			"<div class='mf-name'><h2>" + mf.title( id ) + "</h2><p class='csm-text'>" + mf.description( id ) + "</p></div>" +
			( supported ? "<label class='mf-switch'><input type='checkbox' data-role='none' class='mf-check'" + ( checked ? " checked='checked'" : "" ) +
				" aria-label='" + mf.title( id ) + "'><span></span></label>" : "" ) +
		"</div>" +
		"<div class='mf-status " + status.cls + "'><i class='csm-dot'></i><span>" + status.text + "</span></div>" +
		( note && supported ? "<p class='csm-hint'>" + note + "</p>" : "" ) +
		( supported ? "<div class='mf-tools'>" +
			arrow( "mf-up", _( "Move up" ), "M6 15l6-6 6 6", index === 0 ) +
			arrow( "mf-down", _( "Move down" ), "M6 9l6 6 6-6", index === total - 1 ) +
			"<span class='mf-pos'>" + ( checked ? _( "Position on the start page:" ) + " <b class='mf-pos-nr'></b>" : _( "Not on the start page" ) ) + "</span>" +
			( entry.setup && entry.setup !== entry.hash ? "<a href='#' class='mf-goto' data-hash='" + entry.setup + "'>" + _( "Set up" ) + "</a>" : "" ) +
			"<a href='#' class='mf-goto' data-hash='" + entry.hash + "'>" + _( "Open" ) + "</a>" +
		"</div>" : "" ) +
		"</section>";
};

OSApp.MainFunctions.render = function( page ) {
	var _ = OSApp.Language._,
		mf = OSApp.MainFunctions,
		state = mf._state,
		order = page.data( "mfOrder" ),
		checked = page.data( "mfChecked" ),
		direct = !!page.data( "mfDirect" ),
		movable = order.filter( function( id ) {
			return !!state.supported[ id ];
		} ),
		html = "",
		position = 0,
		where;

	if ( state.local ) {
		where = OSApp.IrrigationExt.notice( _( "This controller firmware has no store for app settings: the selection is saved in this app and applies on this device only." ), "irx-warn" );
	} else if ( state.storeFailed ) {
		where = OSApp.IrrigationExt.notice( _( "The controller did not answer when the selection was read. Shown is the last known one." ), "irx-warn" );
	} else {
		where = "<p class='csm-hint'>" + _( "The selection is saved on the controller and applies on every device." ) + "</p>";
	}

	html += "<section class='csm-card mf-intro'><p class='csm-text'>" +
		_( "Select the functions you use. The start page shows the selected ones one below the other, in the order set here; the menu hides the others." ) + "</p>" +
		( state.stored === null ? "<p class='csm-hint'>" + _( "Nothing is saved yet: this is the suggestion from the state of the controller." ) + "</p>" : "" ) +
		"</section>";

	order.forEach( function( id ) {
		var index = movable.indexOf( id );
		html += mf.cardHtml( id, !!checked[ id ] && !!state.supported[ id ], index, movable.length );
	} );

	if ( mf.directPossible( mf.pageSelection( page ) ) ) {
		html += "<section class='csm-card mf-card mf-direct" + ( direct ? " mf-on" : "" ) + "'>" +
			"<div class='mf-top'>" +
				"<div class='mf-name'><h2>" + _( "Start without the overview" ) + "</h2><p class='csm-text'>" +
					_( "The app opens the zones and programs with the sensors and monitors right away, without the summary in front." ) + "</p></div>" +
				"<label class='mf-switch'><input type='checkbox' data-role='none' class='mf-direct-check'" + ( direct ? " checked='checked'" : "" ) +
					" aria-label='" + _( "Start without the overview" ) + "'><span></span></label>" +
			"</div></section>";
	}

	html += ( page.data( "mfHint" ) ? "<div class='csm-info mf-saved' role='status'>" + page.data( "mfHint" ) + "</div>" : "" ) +
		"<a href='#' class='csm-btn csm-btn-main mf-save'>" + _( "Save" ) + "</a>" +
		where +
		"<a href='#' class='csm-link mf-home'>" + _( "To the start page" ) + "</a>";

	page.find( ".irx-body" ).html( html );

	page.find( ".mf-pos-nr" ).each( function() {
		$( this ).text( ++position );
	} );
};

// The selection as it is on the page: the checked functions in their order
OSApp.MainFunctions.pageSelection = function( page ) {
	var state = OSApp.MainFunctions._state,
		checked = page.data( "mfChecked" );

	return page.data( "mfOrder" ).filter( function( id ) {
		return !!checked[ id ] && !!state.supported[ id ];
	} );
};

OSApp.MainFunctions.save = function( page ) {
	var _ = OSApp.Language._,
		mf = OSApp.MainFunctions,
		state = mf._state,
		selection = mf.pageSelection( page ),
		switches = {},
		changes, queue, next;

	if ( state.incomplete ) {
		OSApp.Errors.showError( _( "The controller did not answer completely. Refresh the page and try again." ), 3500 );
		return;
	}
	if ( !selection.length ) {
		OSApp.Errors.showError( _( "At least one main function must stay selected." ), 3500 );
		return;
	}

	changes = mf.changes( state.effective, selection, {
		cs: state.info.cg ? { en: state.info.cg.en } : null,
		wb: state.info.wb ? { en: state.info.wb.en } : null,
		classic: {
			running: mf.programs().some( function( p ) {
				return p.en;
			} ),
			restorable: mf.restorable( state.programsOff, mf.programs() ).length > 0
		}
	} );
	queue = changes.off.map( function( id ) {
		return { id: id, on: false };
	} ).concat( changes.on.map( function( id ) {
		return { id: id, on: true };
	} ) );

	next = function() {
		var item = queue.shift();

		if ( !item ) {
			mf.commit( page, selection, switches );
			return;
		}
		mf.ask( mf.question( item.id, item.on ) ).then( function( answer ) {
			if ( answer === "cancel" ) {
				return;
			}
			if ( answer === "do" ) {
				switches[ item.id ] = item.on;
			}
			next();
		} );
	};
	next();
};

// Carry out a save: first the switches on the controller, then the selection
OSApp.MainFunctions.commit = function( page, selection, switches ) {
	var _ = OSApp.Language._,
		mf = OSApp.MainFunctions,
		state = mf._state,
		chain = $.Deferred().resolve().promise(),
		done = [];

	$.mobile.loading( "show" );

	Object.keys( switches ).forEach( function( id ) {
		chain = chain.then( function() {
			return mf.setEnabled( id, switches[ id ] ).then( function() {
				done.push( id === "classic" ?
					( switches[ id ] ? _( "Programs enabled" ) : _( "Programs disabled" ) ) :
					mf.title( id ) + ": " + ( switches[ id ] ? _( "switched on" ) : _( "switched off" ) ) );
			} );
		} );
	} );

	chain.then( function() {
		return mf.store( selection, !!page.data( "mfDirect" ) );
	} ).then( function() {
		$.mobile.loading( "hide" );
		page.data( "mfOrder", mf.setupOrder( selection ) );
		page.data( "mfHint", ( state.local ? _( "Saved in this app." ) : _( "Saved on the controller." ) ) +
			( done.length ? " " + done.join( ", " ) + "." : "" ) );
		mf.render( page );
	}, function( reply ) {
		OSApp.IrrigationExt.showFailure( reply );
		page.data( "mfHint", "" );
		mf.render( page );
	} );
};

OSApp.MainFunctions.bindEvents = function( page ) {
	var mf = OSApp.MainFunctions;

	page.on( "change", ".mf-check", function() {
		var checked = page.data( "mfChecked" );

		checked[ $( this ).closest( ".mf-card" ).data( "id" ) ] = $( this ).is( ":checked" );
		page.data( "mfHint", "" );
		mf.render( page );
	} );

	page.on( "change", ".mf-direct-check", function() {
		page.data( "mfDirect", $( this ).is( ":checked" ) );
		page.data( "mfHint", "" );
		mf.render( page );
	} );

	page.on( "click", ".mf-move", function() {
		var state = mf._state,
			id = $( this ).closest( ".mf-card" ).data( "id" ),
			delta = $( this ).hasClass( "mf-up" ) ? -1 : 1,
			order = page.data( "mfOrder" ),
			movable = order.filter( function( other ) {
				return !!state.supported[ other ];
			} ),
			fixed = order.filter( function( other ) {
				return !state.supported[ other ];
			} );

		if ( !$( this ).hasClass( "mf-disabled" ) ) {
			page.data( "mfOrder", mf.move( movable, id, delta ).concat( fixed ) );
			page.data( "mfHint", "" );
			mf.render( page );
		}
		return false;
	} );

	page.on( "click", ".mf-goto", function() {
		OSApp.UIDom.changePage( $( this ).data( "hash" ) );
		return false;
	} );

	page.on( "click", ".mf-save", function() {
		mf.save( page );
		return false;
	} );

	page.on( "click", ".mf-home", function() {
		OSApp.UIDom.goHome();
		return false;
	} );
};

OSApp.MainFunctions.displayPage = function() {
	var _ = OSApp.Language._,
		mf = OSApp.MainFunctions,
		page = $( "<div data-role='page' id='" + mf.PAGE_ID + "' class='irx-page mf-page'>" +
				"<div class='ui-content' role='main'><div class='irx-body csm mf'></div></div>" +
			"</div>" ),
		show = function() {
			var state = mf._state,
				checked = {};

			$.mobile.loading( "hide" );
			state.effective.forEach( function( id ) {
				checked[ id ] = true;
			} );
			page.data( "mfOrder", mf.setupOrder( state.effective ) );
			page.data( "mfChecked", checked );
			page.data( "mfDirect", state.direct );
			page.data( "mfHint", "" );
			mf.render( page );
		};

	OSApp.IrrigationExt.stopTimer();

	OSApp.UIDom.changeHeader( {
		title: _( "Main Functions" ),
		leftBtn: {
			icon: "carat-l",
			text: _( "Back" ),
			class: "ui-toolbar-back-btn",
			on: function() {
				OSApp.UIDom.goBack();
			}
		},
		rightBtn: {
			icon: "refresh",
			text: screen.width >= 500 ? _( "Refresh" ) : "",
			on: function() {
				$.mobile.loading( "show" );
				mf.load( true ).then( show );
			}
		}
	} );

	mf.bindEvents( page );

	page.one( "pagehide", function() {
		page.detach();
	} );

	$( "#" + mf.PAGE_ID ).remove();
	$.mobile.pageContainer.append( page );
	$.mobile.pageContainer.pagecontainer( "change", page );

	$.mobile.loading( "show" );
	OSApp.IrrigationExt.loadSensors().then( function() {
		mf.load( true ).then( show );
	} );
};
