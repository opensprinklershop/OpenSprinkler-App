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

// Easy sensor setup for crop steering (#sensorwizard): brings one Truebner
// SMT100 on the RS485 bus into use. It sets the Modbus address, creates the
// permittivity and the temperature sensor, the substrate moisture sensor that
// is computed from both, and puts that one into a crop steering table.
//
//   /sc  create or delete a sensor            /sa  set the Modbus address
//   /sr  read a sensor on the next pass       /sl  sensor list with the readings
//   /sf  sensor types the firmware knows      /cg  crop steering tables
//
// /sa without "from" speaks to every sensor on the bus (broadcast); with
// "from" it speaks to the one sensor at that address. A firmware that does not
// know "from" ignores it and broadcasts, so the targeted way is offered only
// after the firmware has shown that it checks the parameter (see detect()).

var OSApp = OSApp || {};
OSApp.SensorWizard = OSApp.SensorWizard || {};

OSApp.SensorWizard.PAGE_ID = "sensorwizard";
OSApp.SensorWizard.MIN_NR = 1;				// lowest sensor number the assistant uses
OSApp.SensorWizard.READ_INTERVAL = 600;		// seconds, as the sensor editor suggests
OSApp.SensorWizard.ADDRESS_TIMEOUT = 40000;	// setting an address takes a few seconds
OSApp.SensorWizard.READ_TRIES = 8;
OSApp.SensorWizard.READ_WAIT = 2500;

OSApp.SensorWizard.TYPE = { MOISTURE: 1, TEMPERATURE: 2, PERMITTIVITY: 3, SUBSTRATE: 70 };

// Sensor types that sit on the RS485 bus with a Modbus address in "id"
OSApp.SensorWizard.RS485_TYPES = [ 1, 2, 3, 4, 5, 9 ];

// Substrate presets of the substrate moisture sensor ("sub"); 255 = own values
OSApp.SensorWizard.SUBSTRATES = [ 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 255 ];

OSApp.SensorWizard._state = null;
OSApp.SensorWizard._options = null;

// ============================================================================
// Pure helpers (covered by test/tests/sensor_wizard_checks.js)
// ============================================================================

OSApp.SensorWizard.rs485Sensors = function( sensors ) {
	return ( Array.isArray( sensors ) ? sensors : [] ).filter( function( sensor ) {
		return !!sensor && OSApp.SensorWizard.RS485_TYPES.indexOf( sensor.type ) !== -1;
	} );
};

// "17" -> 17; null for anything that is not a Modbus address (1..247)
OSApp.SensorWizard.parseAddress = function( value ) {
	var text = String( value === undefined || value === null ? "" : value ).trim(),
		n = parseInt( text, 10 );

	if ( !/^\d+$/.test( text ) || n < 1 || n > 247 ) {
		return null;
	}
	return n;
};

// The RS485 sensors that use an address
OSApp.SensorWizard.addressUsers = function( sensors, address ) {
	return OSApp.SensorWizard.rs485Sensors( sensors ).filter( function( sensor ) {
		return sensor.id === address;
	} );
};

// Smallest address (1..247) no RS485 sensor uses, null when all are taken
OSApp.SensorWizard.freeAddress = function( sensors ) {
	var used = {},
		i;

	OSApp.SensorWizard.rs485Sensors( sensors ).forEach( function( sensor ) {
		used[ sensor.id ] = true;
	} );
	for ( i = 1; i <= 247; i++ ) {
		if ( !used[ i ] ) {
			return i;
		}
	}
	return null;
};

// "count" new sensor numbers in a row, above every existing one (as the
// sensor editor does, so the log of a deleted sensor is never taken over)
OSApp.SensorWizard.nextSensorNrs = function( sensors, count, min ) {
	var next = Math.max( 1, parseInt( min, 10 ) || 1 ),
		out = [],
		i;

	( Array.isArray( sensors ) ? sensors : [] ).forEach( function( sensor ) {
		if ( sensor && sensor.nr >= next ) {
			next = sensor.nr + 1;
		}
	} );
	for ( i = 0; i < count; i++ ) {
		out.push( next + i );
	}
	return out;
};

// How the address is dealt with: "broadcast" (new sensor), "targeted"
// (known address, moved to another one) or "keep" (known address, left alone)
OSApp.SensorWizard.addressMode = function( state ) {
	if ( state.way !== "known" ) {
		return "broadcast";
	}
	return state.action === "set" ? "targeted" : "keep";
};

// The address the sensors are created with
OSApp.SensorWizard.finalAddress = function( state ) {
	return OSApp.SensorWizard.addressMode( state ) === "keep" ? state.current : state.target;
};

// Check the first step. Returns a code ("" = fine): name, current, target,
// same, taken, alone, targeted
OSApp.SensorWizard.checkAddressStep = function( state, sensors ) {
	var wizard = OSApp.SensorWizard,
		mode = wizard.addressMode( state );

	if ( !String( state.name || "" ).trim() ) {
		return "name";
	}
	if ( mode !== "broadcast" && wizard.parseAddress( state.current ) === null ) {
		return "current";
	}
	if ( mode === "keep" ) {
		return "";
	}
	if ( wizard.parseAddress( state.target ) === null ) {
		return "target";
	}
	if ( mode === "targeted" && state.target === state.current ) {
		return "same";
	}
	if ( wizard.addressUsers( sensors, state.target ).length ) {
		return "taken";
	}
	if ( mode === "broadcast" && !state.alone ) {
		return "alone";
	}
	if ( mode === "targeted" && state.fromSupported !== true ) {
		return "targeted";
	}
	return "";
};

// Parameters of the /sa call that writes the address; null when nothing has
// to be written. A new sensor whose address was read before (state.found) is
// addressed directly instead of by broadcast.
OSApp.SensorWizard.addressParams = function( state ) {
	var mode = OSApp.SensorWizard.addressMode( state ),
		found = typeof state.found === "number" ? state.found : null,
		params;

	if ( mode === "keep" || ( mode === "broadcast" && found === state.target ) ) {
		return null;
	}
	params = { nr: state.nr.perm, id: state.target };
	if ( mode === "targeted" ) {
		params.from = state.current;
	} else if ( found !== null ) {
		params.from = found;
	}
	return params;
};

// Parameters of the /sa call that only reads: without an address the one
// sensor on the bus is asked for its address (broadcast, changes nothing),
// with an address the call tells whether a sensor answers there.
OSApp.SensorWizard.findParams = function( nr, address ) {
	var params = { nr: nr, find: 1 };

	if ( address !== undefined && address !== null ) {
		params.from = address;
	}
	return params;
};

// The parts of the address work in their order: "find" (look for the sensor),
// "free" (nobody answers at the new address), "addr" (write the address)
OSApp.SensorWizard.addressPlan = function( state ) {
	var mode = OSApp.SensorWizard.addressMode( state ),
		plan = [];

	if ( state.findSupported === true ) {
		plan.push( "find" );
		if ( mode !== "keep" ) {
			plan.push( "free" );
		}
	}
	if ( mode !== "keep" ) {
		plan.push( "addr" );
	}
	return plan;
};

// The sensor list without the sensors this run of the assistant has created
OSApp.SensorWizard.foreignSensors = function( sensors, state ) {
	var own = ( state.created || [] ).map( function( kind ) {
			return state.nr[ kind ];
		} );

	return ( sensors || [] ).filter( function( sensor ) {
		return sensor && own.indexOf( sensor.nr ) === -1;
	} );
};

// Parameters of the /sc call that creates one of the sensors: "perm", "temp" or "moist"
OSApp.SensorWizard.sensorParams = function( kind, state ) {
	var wizard = OSApp.SensorWizard,
		params = {
			nr: state.nr[ kind ],
			type: 0,
			group: 0,
			name: state.names[ kind ],
			ip: 0,
			port: 0,
			id: wizard.finalAddress( state ),
			ri: wizard.READ_INTERVAL,
			enable: 1,
			log: 1,
			show: 1
		};

	if ( kind === "perm" ) {
		params.type = wizard.TYPE.PERMITTIVITY;
	} else if ( kind === "temp" ) {
		params.type = wizard.TYPE.TEMPERATURE;
	} else if ( state.type70 ) {

		// Computed from the two sensors above, no bus address of its own
		params.type = wizard.TYPE.SUBSTRATE;
		params.id = 0;
		params.psn = state.nr.perm;
		params.tsn = state.nr.temp;
		params.sub = state.sub;

		// Water bound in peat or coco does not follow the temperature curve of
		// free water: new sensors start without that correction
		params.tc = 0;
		if ( state.sub === 255 ) {
			params.edry = state.edry;
			params.por = state.por;
		}
	} else {

		// Older firmware: the moisture reading of the SMT100 itself
		params.type = wizard.TYPE.MOISTURE;
	}
	return params;
};

// Check the own substrate values. Returns "" or "edry" / "por"
OSApp.SensorWizard.checkSubstrate = function( state ) {
	if ( !state.type70 || state.sub !== 255 ) {
		return "";
	}
	if ( typeof state.edry !== "number" || isNaN( state.edry ) || state.edry < 1 || state.edry > 30 ) {
		return "edry";
	}
	if ( typeof state.por !== "number" || isNaN( state.por ) || state.por < 1 || state.por > 100 ) {
		return "por";
	}
	return "";
};

// The crop steering configuration with the sensor in a table. assign:
// { mode: "zone" | "new", sid }. Returns null when the table cannot be found or exists already.
OSApp.SensorWizard.assignZone = function( config, assign, sensorNr, defaults, band ) {
	var out = { en: config.en, zones: config.zones.map( function( zone ) {
			return $.extend( {}, zone );
		} ) },
		index = -1,
		zone, i;

	for ( i = 0; i < out.zones.length; i++ ) {
		if ( out.zones[ i ].sid === assign.sid ) {
			index = i;
		}
	}

	if ( assign.mode === "zone" ) {
		if ( index === -1 ) {
			return null;
		}
		out.zones[ index ].sn = sensorNr;
		return out;
	}

	if ( index !== -1 ) {
		return null;
	}
	zone = $.extend( {}, defaults, { sid: assign.sid, sn: sensorNr } );
	if ( band ) {
		zone.dbl = band[ 0 ];
		zone.dbh = band[ 1 ];
	}
	out.zones.push( zone );
	return out;
};

// ============================================================================
// Texts
// ============================================================================

OSApp.SensorWizard.substrateName = function( sub ) {
	var _ = OSApp.Language._;

	return {
		0: _( "Mineral soil" ),
		1: _( "Peat" ),
		2: _( "Coco" ),
		3: _( "Bark" ),
		4: _( "Perlite" ),
		5: _( "Rockwool" ),
		6: _( "Living soil" ),
		7: _( "Grow soil" ),
		8: _( "Potting soil" ),
		9: _( "Sand" ),
		10: _( "Pumice" ),
		11: _( "Expanded clay" ),
		255: _( "Own values" )
	}[ sub ] || String( sub );
};

OSApp.SensorWizard.sensorNames = function( base ) {
	var _ = OSApp.Language._;

	base = String( base || "" ).trim();
	return {
		perm: base + " " + _( "Permittivity" ),
		temp: base + " " + _( "Temperature" ),
		moist: base + " " + _( "Substrate moisture" )
	};
};

OSApp.SensorWizard.checkMessage = function( code ) {
	var _ = OSApp.Language._;

	return {
		name: _( "Please enter a name." ),
		current: _( "Please enter the current address of the sensor (1 to 247)." ),
		target: _( "Please enter the new address (1 to 247)." ),
		same: _( "The new address is the current one. Choose to keep the address instead." ),
		taken: _( "This address is already used by another sensor. Choose a free one." ),
		alone: _( "Please confirm that only this sensor is connected." ),
		targeted: _( "This controller firmware cannot change the address of a single sensor." ),
		edry: _( "Please check this value:" ) + " " + _( "Permittivity of the dry substrate (1 to 30)" ),
		por: _( "Please check this value:" ) + " " + _( "Porosity (1 to 100 %)" )
	}[ code ] || "";
};

// Message for a failed request of the assistant
OSApp.SensorWizard.failureMessage = function( what, reply ) {
	var _ = OSApp.Language._,
		code = reply && typeof reply === "object" && typeof reply.result === "number" ? reply.result : null;

	if ( what === "find" && code === 16 ) {
		return _( "No sensor answered, or several sensors answered at once. Disconnect all other sensors from the bus, check the wiring and the power supply and try again." ) + " (Error 16)";
	}
	if ( what === "findAt" && code === 16 ) {
		return _( "No sensor answers at this address. Check the address, the wiring and the power supply of the sensor." ) + " (Error 16)";
	}
	if ( what === "address" && code === 16 ) {
		return _( "The sensor did not answer or the bus is busy. Check the wiring and the power supply of the sensor and try again." ) + " (Error 16)";
	}
	if ( what === "address" && code === 17 ) {
		return _( "The controller refused the address." ) + " (Error 17)";
	}
	if ( code === 65 ) {
		return _( "Not enough storage space on the device to save this new entry. Please delete unused sensors, monitors or logs (or reduce logging) before adding new ones." ) + " (Error 65)";
	}
	return OSApp.IrrigationExt.errorMessage( reply );
};

// ============================================================================
// Requests
// ============================================================================

// A sensor request without the automatic error popups of the app: the
// assistant shows every failure itself. Rejects with the reply on an error code.
OSApp.SensorWizard.call = function( endpoint, params, timeout ) {
	var options = { rawResult: true, noRetry: true };

	if ( timeout ) {
		options.timeout = timeout;
	}
	return OSApp.IrrigationExt.request( endpoint, params, options );
};

// Find out what the firmware can do: the substrate moisture sensor (type 70 in
// the list of sensor types) and the targeted address change. The probe of the
// latter addresses no sensor ("nr" 0) and an impossible address, so it does
// nothing on any firmware: a new one answers "out of range" (17), an old one
// "data missing" (16).
OSApp.SensorWizard.detect = function() {
	var wizard = OSApp.SensorWizard,
		state = wizard._state,
		defer = $.Deferred(),
		pending = 3,
		step = function() {
			if ( --pending === 0 ) {
				defer.resolve();
			}
		};

	// Reading an address ("find"): asked the same harmless way
	wizard.call( "sa", { nr: 0, find: 1, from: 999 } ).then( function() {
		state.findSupported = false;
		step();
	}, function( reply ) {
		state.findSupported = !!reply && typeof reply === "object" && reply.result === 17;
		step();
	} );

	OSApp.Analog.getSupportedSensorTypes( true ).then( function( types ) {
		state.type70 = ( Array.isArray( types ) ? types : [] ).some( function( type ) {
			return type.type === wizard.TYPE.SUBSTRATE;
		} );
		step();
	}, function() {
		state.type70 = false;
		step();
	} );

	wizard.call( "sa", { nr: 0, id: 1, from: 999 } ).then( function() {
		state.fromSupported = false;
		step();
	}, function( reply ) {
		state.fromSupported = !!reply && typeof reply === "object" && reply.result === 17;
		step();
	} );

	return defer.promise();
};

OSApp.SensorWizard.reloadSensors = function() {
	var defer = $.Deferred();

	OSApp.Analog.updateAnalogSensor().always( function() {
		defer.resolve( OSApp.IrrigationExt.getSensors() );
	} );
	return defer.promise();
};

// Ask the controller to read the sensors now and wait for valid values.
// Resolves with { nr: sensor }, rejects when a sensor stays without a reading.
OSApp.SensorWizard.readSensors = function( nrs ) {
	var wizard = OSApp.SensorWizard,
		defer = $.Deferred(),
		tries = 0,
		check = function() {
			wizard.reloadSensors().then( function() {
				var found = {},
					ok = true;

				nrs.forEach( function( nr ) {
					var sensor = OSApp.IrrigationExt.getSensor( nr );

					found[ nr ] = sensor;
					if ( !sensor || !sensor.data_ok || !sensor.last ) {
						ok = false;
					}
				} );

				if ( ok ) {
					defer.resolve( found );
				} else if ( ++tries >= wizard.READ_TRIES ) {
					defer.reject( found );
				} else {
					setTimeout( check, wizard.READ_WAIT );
				}
			} );
		},
		chain = $.Deferred().resolve().promise();

	nrs.forEach( function( nr ) {
		chain = chain.then( function() {
			var done = $.Deferred();

			// A failed trigger is no reason to stop: the sensor is read on its interval anyway
			OSApp.IrrigationExt.request( "sr", { nr: nr }, { rawResult: true } ).always( function() {
				done.resolve();
			} );
			return done.promise();
		} );
	} );
	chain.then( function() {
		setTimeout( check, wizard.READ_WAIT );
	} );

	return defer.promise();
};

OSApp.SensorWizard.deleteSensors = function( nrs ) {
	var wizard = OSApp.SensorWizard,
		chain = $.Deferred().resolve().promise();

	nrs.forEach( function( nr ) {
		chain = chain.then( function() {
			return wizard.call( "sc", { nr: nr, type: 0 } );
		} );
	} );
	return chain.then( function() {
		return wizard.reloadSensors();
	} );
};

// ============================================================================
// Work of the steps
// ============================================================================

OSApp.SensorWizard.newState = function( options ) {
	var _ = OSApp.Language._,
		sensors = OSApp.IrrigationExt.getSensors(),
		sid = options && typeof options.sid === "number" ? options.sid : null,
		tables = options && typeof options.tables === "number" ? options.tables : 0;

	return {
		step: 1,
		busy: false,
		name: sid !== null ? $( "<span>" ).html( OSApp.IrrigationExt.stationName( sid ) ).text() : _( "Grow table" ) + " " + ( tables + 1 ),
		way: "new",
		action: "keep",
		target: OSApp.SensorWizard.freeAddress( sensors ),
		current: 1,
		alone: false,
		fromSupported: null,
		findSupported: null,
		found: null,				// address the sensor answered with
		permId: null,				// address the permittivity sensor was created with
		type70: null,
		nr: { perm: 0, temp: 0, moist: 0 },
		names: { perm: "", temp: "", moist: "" },
		created: [],				// kinds that exist on the controller
		done: {},					// finished parts: perm, addr, temp, read, moist, mread
		running: "",				// part in work
		error: null,				// { part, text }
		reading: {},				// last readings by kind
		sub: 2,
		edry: 3,
		por: 80,
		cg: null,
		assign: { mode: "none", sid: sid },
		presetSid: sid,
		enable: true,
		table: "",					// what was done in the last step
		finished: false
	};
};

OSApp.SensorWizard.fail = function( page, part, text ) {
	var state = OSApp.SensorWizard._state;

	state.busy = false;
	state.running = "";
	state.error = { part: part, text: text };
	$.mobile.loading( "hide" );
	OSApp.SensorWizard.render( page );
};

// Step 2: create the permittivity sensor, set the address, create the
// temperature sensor and check the readings. Goes on where it stopped.
OSApp.SensorWizard.runCreate = function( page ) {
	var _ = OSApp.Language._,
		wizard = OSApp.SensorWizard,
		state = wizard._state,
		start = function( part ) {
			state.running = part;
			state.error = null;
			wizard.render( page );
		},
		create = function( kind, next ) {
			start( kind );
			wizard.call( "sc", wizard.sensorParams( kind, state ) ).then( function() {
				if ( state.created.indexOf( kind ) === -1 ) {
					state.created.push( kind );
				}
				if ( kind === "perm" ) {
					state.permId = wizard.finalAddress( state );
				}
				state.done[ kind ] = true;
				next();
			}, function( reply ) {
				wizard.fail( page, kind, wizard.failureMessage( "create", reply ) );
			} );
		},
		read = function() {
			start( "read" );
			wizard.readSensors( [ state.nr.perm, state.nr.temp ] ).then( function( found ) {
				state.reading.perm = found[ state.nr.perm ];
				state.reading.temp = found[ state.nr.temp ];
				state.done.read = true;
				state.busy = false;
				state.running = "";
				wizard.render( page );
			}, function() {
				wizard.fail( page, "read", _( "No reading from the sensor at address" ) + " " + wizard.finalAddress( state ) + ". " +
					_( "Check the wiring and the address and try again." ) );
			} );
		},
		temp = function() {
			if ( state.done.temp ) {
				read();
			} else {
				create( "temp", read );
			}
		},
		write = function() {
			var params = wizard.addressParams( state );

			if ( state.done.addr || params === null ) {
				state.done.addr = true;
				temp();
				return;
			}

			// The targeted change must never go to a firmware that would broadcast it
			if ( params.from !== undefined && state.fromSupported !== true ) {
				wizard.fail( page, "addr", wizard.checkMessage( "targeted" ) );
				return;
			}

			start( "addr" );
			wizard.call( "sa", params, wizard.ADDRESS_TIMEOUT ).then( function() {
				state.done.addr = true;
				temp();
			}, function( reply ) {
				wizard.fail( page, "addr", wizard.failureMessage( "address", reply ) );
			} );
		},

		// Nobody may answer at the new address before it is written
		free = function() {
			if ( state.findSupported !== true || state.done.free || wizard.addressParams( state ) === null ) {
				state.done.free = true;
				write();
				return;
			}
			start( "free" );
			wizard.call( "sa", wizard.findParams( state.nr.perm, state.target ), wizard.ADDRESS_TIMEOUT ).then( function() {
				wizard.fail( page, "free", _( "A sensor already answers at address %to%. Choose another address." ).replace( "%to%", state.target ) );
			}, function( reply ) {
				if ( reply && typeof reply === "object" && reply.result === 16 ) {
					state.done.free = true;
					write();
				} else {
					wizard.fail( page, "free", wizard.failureMessage( "address", reply ) );
				}
			} );
		},

		// Look for the sensor first: reading changes nothing on the bus
		address = function() {
			var mode = wizard.addressMode( state );

			if ( state.findSupported !== true || state.done.find ) {
				free();
				return;
			}
			start( "find" );
			wizard.call( "sa", wizard.findParams( state.nr.perm, mode === "broadcast" ? null : state.current ), wizard.ADDRESS_TIMEOUT ).then( function( reply ) {
				var found = wizard.parseAddress( reply && reply.addr );

				if ( found === null ) {
					wizard.fail( page, "find", wizard.failureMessage( mode === "broadcast" ? "find" : "findAt", { result: 16 } ) );
					return;
				}
				state.found = found;
				state.done.find = true;
				free();
			}, function( reply ) {
				wizard.fail( page, "find", wizard.failureMessage( mode === "broadcast" ? "find" : "findAt", reply ) );
			} );
		};

	if ( state.busy ) {
		return;
	}
	state.busy = true;
	state.step = 2;

	if ( state.done.perm ) {

		// The address was changed on the first step after the sensor was created
		if ( state.permId !== wizard.finalAddress( state ) ) {
			create( "perm", address );
		} else {
			address();
		}
		return;
	}

	// Numbers and names are fixed with the first sensor that is created
	start( "perm" );
	wizard.reloadSensors().then( function( sensors ) {
		var nrs = wizard.nextSensorNrs( sensors, 3, wizard.MIN_NR );

		if ( wizard.addressMode( state ) !== "keep" && wizard.addressUsers( wizard.foreignSensors( sensors, state ), state.target ).length ) {
			state.step = 1;
			wizard.fail( page, "form", wizard.checkMessage( "taken" ) );
			return;
		}
		state.nr = { perm: nrs[ 0 ], temp: nrs[ 1 ], moist: nrs[ 2 ] };
		state.names = wizard.sensorNames( state.name );
		create( "perm", address );
	} );
};

// Step 3: create the substrate moisture sensor and read it
OSApp.SensorWizard.runMoisture = function( page ) {
	var _ = OSApp.Language._,
		wizard = OSApp.SensorWizard,
		state = wizard._state,
		read = function() {
			state.running = "mread";
			state.error = null;
			wizard.render( page );
			wizard.readSensors( [ state.nr.moist ] ).then( function( found ) {
				state.reading.moist = found[ state.nr.moist ];
				state.done.mread = true;
				state.busy = false;
				state.running = "";
				wizard.render( page );
			}, function() {
				wizard.fail( page, "mread", _( "The substrate moisture sensor has no valid reading yet." ) + " " +
					_( "It needs a valid permittivity reading." ) );
			} );
		};

	if ( state.busy ) {
		return;
	}
	state.busy = true;

	if ( state.done.moist ) {
		read();
		return;
	}

	state.running = "moist";
	state.error = null;
	wizard.render( page );
	wizard.call( "sc", wizard.sensorParams( "moist", state ) ).then( function() {
		state.created.push( "moist" );
		state.done.moist = true;
		read();
	}, function( reply ) {
		wizard.fail( page, "moist", wizard.failureMessage( "create", reply ) );
	} );
};

// Step 4: load the crop steering tables
OSApp.SensorWizard.loadTables = function( page, keepError ) {
	var wizard = OSApp.SensorWizard,
		state = wizard._state;

	state.step = 4;
	state.error = keepError ? state.error : null;
	state.cg = null;
	state.busy = true;
	wizard.render( page );

	OSApp.IrrigationExt.request( "cg" ).then( function( data ) {
		var zones = Array.isArray( data.zones ) ? data.zones : [],
			known = zones.some( function( zone ) {
				return zone.sid === state.presetSid;
			} );

		state.cg = data;
		state.busy = false;
		if ( state.presetSid !== null && !keepError ) {
			state.assign = { mode: known ? "zone" : "new", sid: state.presetSid };
		}
		wizard.render( page );
	}, function() {
		state.cg = false;
		state.busy = false;
		wizard.render( page );
	} );
};

// Step 4: put the moisture sensor into a table (or not) and finish
OSApp.SensorWizard.runAssign = function( page ) {
	var _ = OSApp.Language._,
		wizard = OSApp.SensorWizard,
		ext = OSApp.IrrigationExt,
		state = wizard._state,
		finish = function( text ) {
			state.table = text;
			state.finished = true;
			state.busy = false;
			state.step = 5;
			$.mobile.loading( "hide" );
			wizard.render( page );
		},
		extended, config, name;

	if ( state.busy ) {
		return;
	}
	if ( state.assign.mode === "none" || !state.cg ) {
		finish( "" );
		return;
	}
	if ( typeof state.assign.sid !== "number" || isNaN( state.assign.sid ) || state.assign.sid < 0 ) {
		OSApp.Errors.showError( _( "Please check this value:" ) + " " + _( "Station" ) );
		return;
	}

	extended = ext.cgExtended( state.cg );
	config = wizard.assignZone( ext.cgConfig( state.cg ), state.assign, state.nr.moist, ext.CG_ZONE_DEFAULTS,
		extended ? OSApp.CropSteeringMain.defaultBand( 1 ) : null );
	if ( !config ) {
		wizard.fail( page, "assign", _( "The tables have changed in the meantime. Please choose again." ) );
		state.assign = { mode: "none", sid: null };
		wizard.loadTables( page, true );
		return;
	}
	if ( !state.cg.en && state.enable ) {
		config.en = 1;
	}
	name = ext.stationName( state.assign.sid );

	state.busy = true;
	state.error = null;
	$.mobile.loading( "show" );
	ext.save( "cg", config, ext.CG_ZONE_DEFAULTS ).then( function( data ) {
		state.cg = data;
		finish( ( state.assign.mode === "new" ? _( "New table" ) : _( "Grow table" ) ) + " " + name +
			( data.en ? "" : " (" + _( "crop steering is switched off" ) + ")" ) );
	}, function( reply ) {
		wizard.fail( page, "assign", ext.errorMessage( reply ) );
	} );
};

// ============================================================================
// Rendering
// ============================================================================

OSApp.SensorWizard.createdList = function() {
	var state = OSApp.SensorWizard._state;

	return state.created.map( function( kind ) {
		return OSApp.IrrigationExt.esc( state.names[ kind ] ) + " (" + OSApp.Language._( "No." ) + " " + state.nr[ kind ] + ")";
	} );
};

OSApp.SensorWizard.stepsHtml = function() {
	var _ = OSApp.Language._,
		state = OSApp.SensorWizard._state,
		titles = [ _( "Connect" ), _( "Sensors" ), _( "Substrate" ), _( "Grow table" ) ],
		html = "",
		i;

	for ( i = 0; i < titles.length; i++ ) {
		html += "<li class='" + ( state.step > i + 1 ? "swz-done" : ( state.step === i + 1 ? "swz-now" : "" ) ) + "'" +
			( state.step === i + 1 ? " aria-current='step'" : "" ) + "><i>" + ( i + 1 ) + "</i><span>" + titles[ i ] + "</span></li>";
	}
	return "<ol class='swz-steps'>" + html + "</ol>";
};

OSApp.SensorWizard.fieldHtml = function( cls, label, value, attrs ) {
	return "<label class='swz-field'><span>" + label + "</span>" +
		"<input data-role='none' class='" + cls + "' value='" + OSApp.IrrigationExt.esc( value === null || value === undefined ? "" : value ) + "' " + ( attrs || "" ) + "></label>";
};

OSApp.SensorWizard.radioHtml = function( name, value, current, title, text, disabled ) {
	return "<label class='swz-radio" + ( disabled ? " swz-disabled" : "" ) + "'><input type='radio' data-role='none' name='" + name + "' value='" + value + "'" +
		( value === current ? " checked='checked'" : "" ) + ( disabled ? " disabled='disabled'" : "" ) + ">" +
		"<span><b>" + title + "</b>" + ( text ? "<small>" + text + "</small>" : "" ) + "</span></label>";
};

OSApp.SensorWizard.errorHtml = function() {
	var state = OSApp.SensorWizard._state;

	return state.error ? "<div class='csm-alert swz-error' role='alert'><span>" + state.error.text + "</span></div>" : "";
};

OSApp.SensorWizard.buttonsHtml = function( main, mainCls, more ) {
	var _ = OSApp.Language._;

	return ( main ? "<a href='#' class='csm-btn csm-btn-main " + mainCls + "'>" + main + "</a>" : "" ) +
		( more || "" ) +
		"<a href='#' class='csm-btn swz-cancel'>" + _( "Cancel" ) + "</a>";
};

OSApp.SensorWizard.addressHtml = function() {
	var _ = OSApp.Language._,
		wizard = OSApp.SensorWizard,
		ext = OSApp.IrrigationExt,
		state = wizard._state,
		others = wizard.rs485Sensors( ext.getSensors() ),
		number = "type='number' inputmode='numeric' min='1' max='247' step='1'",
		list = "",
		html, i;

	for ( i = 0; i < others.length; i++ ) {
		list += "<li>" + ext.esc( others[ i ].name ) + " · " + _( "address" ) + " " + others[ i ].id + "</li>";
	}

	html = "<section class='csm-card'>" +
		"<div class='csm-head'><h2>" + _( "Connect the sensor" ) + "</h2></div>" +
		"<p class='csm-text'>" + _( "Connect the Truebner SMT100 to the RS485 port of the controller. The assistant sets its Modbus address and creates the sensors for permittivity, temperature and substrate moisture." ) + "</p>" +
		wizard.fieldHtml( "swz-name", _( "Name of the measuring point" ), state.name, "type='text' maxlength='24' autocomplete='off'" ) +
		"<p class='csm-hint'>" + _( "The sensors are named after it, for example:" ) + " " + ext.esc( wizard.sensorNames( state.name || _( "Grow table" ) ).moist ) + "</p>" +
		"</section>" + wizard.installHtml();

	html += "<section class='csm-card'>" +
		"<div class='csm-head'><h2>" + _( "Address on the RS485 bus" ) + "</h2></div>" +
		"<p class='csm-text'>" + _( "Every sensor on the bus needs its own address (1 to 247)." ) + "</p>" +
		wizard.radioHtml( "swz-way", "new", state.way, _( "New sensor" ),
			_( "Factory state or address unknown. The address is set by a broadcast." ) ) +
		wizard.radioHtml( "swz-way", "known", state.way, _( "Sensor has a known address" ),
			_( "Other sensors may stay connected." ) );

	if ( state.way === "new" ) {
		html += wizard.fieldHtml( "swz-target", _( "New address" ), state.target, number ) +
			"<div class='csm-alert swz-warn" + ( others.length ? " swz-strong" : "" ) + "' role='note'>" +
				"<svg width='20' height='20' viewBox='0 0 24 24' aria-hidden='true'><path d='M12 9v4M12 17h.01'/><path d='M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z'/></svg>" +
				"<span><b>" + _( "Broadcast: only this one sensor may be connected to the bus." ) + "</b> " +
				_( "Disconnect all other Truebner sensors from the bus first." ) + " " +
				_( "Otherwise all Truebner sensors on the bus get the same address." ) +
				( others.length ? " " + _( "According to the sensor list these RS485 sensors are on this controller. Disconnect them first:" ) + "<ul>" + list + "</ul>" : "" ) +
				"</span></div>" +
			"<label class='csm-check'><input type='checkbox' data-role='none' class='swz-alone'" + ( state.alone ? " checked='checked'" : "" ) + ">" +
				"<span>" + _( "All other Truebner sensors are disconnected: only this sensor is connected" ) + "</span></label>" +
			( state.findSupported === true ? "<p class='csm-hint'>" + _( "The assistant first reads the address the sensor has now. Reading changes nothing on the sensor." ) + "</p>" : "" );
	} else {
		html += wizard.fieldHtml( "swz-current", _( "Current address" ), state.current, number ) +
			wizard.radioHtml( "swz-action", "keep", state.action, _( "Keep the address" ),
				_( "Nothing is changed on the sensor." ) ) +
			wizard.radioHtml( "swz-action", "set", state.action, _( "Change to a new address" ),
				state.fromSupported === false ? _( "Needs a newer controller firmware: this one can only set an address by broadcast." ) :
					( state.fromSupported === null ? _( "Checking the controller ..." ) : _( "Only the sensor at the current address is addressed." ) ),
				state.fromSupported !== true ) +
			( state.action === "set" && state.fromSupported === true ? wizard.fieldHtml( "swz-target", _( "New address" ), state.target, number ) : "" );
	}

	html += "</section>" + wizard.errorHtml() +
		wizard.buttonsHtml( _( "Create sensors" ), "swz-create" );
	return html;
};

// Short notes on where and how the sensor goes into the substrate
OSApp.SensorWizard.installHtml = function() {
	var _ = OSApp.Language._,
		notes = [
			_( "The sensor measures about one litre around it: use a pot or block of at least 1 litre with at least 5 cm of substrate on every side. Small rockwool cubes are too small." ),
			_( "No air gaps: press the substrate firmly against the sensor." ),
			_( "Coarse material (coco chips, expanded clay) distorts the reading; coco is uncertain." ),
			_( "Insert the sensor horizontally and on edge, so that no water stands on it." ),
			_( "The black housing holds the temperature probe: it has to be in the substrate too." ),
			_( "No cable joint below the surface." ),
			_( "Below freezing there is no valid moisture reading." )
		];

	return "<details class='csm-card swz-details'><summary>" + _( "Installation notes" ) + "</summary><ul><li>" + notes.join( "</li><li>" ) + "</li></ul></details>";
};

// What limits the accuracy of the moisture reading
OSApp.SensorWizard.accuracyHtml = function() {
	var _ = OSApp.Language._;

	return "<details class='swz-details swz-inline'><summary>" + _( "Accuracy and fertiliser (EC)" ) + "</summary><p>" +
		_( "A high EC (nutrient solution of 2 to 4 mS/cm) raises the measured permittivity; the sensor does not correct that. For exact values calibrate the substrate moisture sensor with your own nutrient solution (sensor editor, calibration with measuring points)." ) + " " +
		_( "Accuracy according to the data sheet: ±3 % with the factory calibration (mineral soils), ±1 % with a calibration for the material." ) +
		"</p></details>";
};

OSApp.SensorWizard.logItem = function( part, text ) {
	var state = OSApp.SensorWizard._state,
		cls = state.error && state.error.part === part ? "swz-fail" :
			( state.done[ part ] ? "swz-ok" : ( state.running === part ? "swz-run" : "swz-wait" ) );

	return "<li class='" + cls + "'><i aria-hidden='true'></i><span>" + text + "</span></li>";
};

OSApp.SensorWizard.readingText = function( kind ) {
	var _ = OSApp.Language._,
		state = OSApp.SensorWizard._state,
		sensor = state.reading[ kind ],
		labels = { perm: _( "Permittivity" ), temp: _( "Temperature" ), moist: _( "Substrate moisture" ) };

	if ( !sensor ) {
		return "";
	}
	// Some firmware paths report the permittivity times 100 (water is about 80)
	return labels[ kind ] + " " + OSApp.IrrigationExt.num( kind === "perm" && sensor.data > 100 ? sensor.data / 100 : sensor.data, kind === "perm" ? 2 : 1 ) +
		( kind !== "perm" && sensor.unit ? " " + OSApp.IrrigationExt.esc( sensor.unit ) : "" );
};

OSApp.SensorWizard.sensorsHtml = function() {
	var _ = OSApp.Language._,
		wizard = OSApp.SensorWizard,
		ext = OSApp.IrrigationExt,
		state = wizard._state,
		mode = wizard.addressMode( state ),
		no = _( "No." ),
		plan = wizard.addressPlan( state ),
		found = typeof state.found === "number" ? state.found : null,
		change = function( from ) {
			return _( "Change the address from %from% to %to%" ).replace( "%from%", from ).replace( "%to%", state.target );
		},
		addressText = mode === "targeted" ? change( state.current ) :
			( mode === "keep" ? _( "Keep address %to%" ).replace( "%to%", state.current ) :
				( found === null ? _( "Set address %to% by broadcast" ).replace( "%to%", state.target ) :
					( found === state.target ? _( "Address %to% is already set" ).replace( "%to%", state.target ) : change( found ) ) ) ),
		findText = state.done.find ? "<b>" + _( "Found: sensor with address %to%" ).replace( "%to%", found ) + "</b>" :
			( mode === "broadcast" ? _( "Look for the sensor" ) : _( "Look for the sensor at address %to%" ).replace( "%to%", state.current ) ),
		back = state.error && [ "find", "free", "addr" ].indexOf( state.error.part ) !== -1,
		html, more = "";

	html = "<section class='csm-card'>" +
		"<div class='csm-head'><h2>" + _( "Create the sensors" ) + "</h2></div>" +
		"<ul class='swz-log'>" +
			wizard.logItem( "perm", ext.esc( state.names.perm ) + " (" + no + " " + state.nr.perm + ")" ) +
			( plan.indexOf( "find" ) !== -1 ? wizard.logItem( "find", findText ) : "" ) +
			( plan.indexOf( "free" ) !== -1 && !( mode === "broadcast" && found === state.target ) ? wizard.logItem( "free", _( "Check that address %to% is free" ).replace( "%to%", state.target ) ) : "" ) +
			( plan.indexOf( "addr" ) !== -1 || plan.length === 0 ? wizard.logItem( "addr", addressText ) : "" ) +
			wizard.logItem( "temp", ext.esc( state.names.temp ) + " (" + no + " " + state.nr.temp + ")" ) +
			wizard.logItem( "read", _( "Check the measurement" ) ) +
		"</ul>" +
		( state.running === "addr" ? "<p class='csm-hint'>" + _( "Setting the address takes a few seconds." ) + "</p>" : "" ) +
		( mode === "broadcast" && state.done.find ? "<p class='csm-hint swz-found-note'>" + _( "An answer does not prove that only one sensor is connected: with several sensors on the bus one of them may answer alone." ) + "</p>" : "" ) +
		( state.done.read ? "<div class='csm-info swz-reading'><b>" + wizard.readingText( "perm" ) + " · " + wizard.readingText( "temp" ) + "</b></div>" : "" ) +
		"</section>" + wizard.errorHtml();

	if ( state.error ) {
		more = "<a href='#' class='csm-btn swz-retry'>" + _( "Try again" ) + "</a>" +
			( back ? "<a href='#' class='csm-btn swz-back'>" + _( "Change the address settings" ) + "</a>" : "" ) +
			( state.error.part === "read" ? "<a href='#' class='csm-btn swz-skip'>" + _( "Continue anyway" ) + "</a>" : "" );
	}
	return html + wizard.buttonsHtml( state.done.read ? _( "Next" ) : "", "swz-to3", more );
};

OSApp.SensorWizard.substrateHtml = function() {
	var _ = OSApp.Language._,
		wizard = OSApp.SensorWizard,
		ext = OSApp.IrrigationExt,
		state = wizard._state,
		started = !!state.done.moist || state.running === "moist" || ( state.error && state.error.part === "moist" ),
		options = "",
		html, more = "";

	wizard.SUBSTRATES.forEach( function( sub ) {
		options += "<option value='" + sub + "'" + ( sub === state.sub ? " selected='selected'" : "" ) + ">" + wizard.substrateName( sub ) + "</option>";
	} );

	html = "<section class='csm-card'>" +
		"<div class='csm-head'><h2>" + _( "Substrate moisture" ) + "</h2></div>";

	if ( state.type70 ) {
		html += "<p class='csm-text'>" + _( "The controller computes the substrate moisture (VWC in %) from permittivity and temperature with the curve of the substrate." ) + "</p>";
		if ( !started ) {
			html += "<label class='swz-field'><span>" + _( "Substrate" ) + "</span><select data-role='none' class='swz-sub'>" + options + "</select></label>" +
				( state.sub === 255 ?
					wizard.fieldHtml( "swz-edry", _( "Permittivity of the dry substrate (1 to 30)" ), state.edry, "type='number' inputmode='decimal' min='1' max='30' step='any'" ) +
					wizard.fieldHtml( "swz-por", _( "Porosity (1 to 100 %)" ), state.por, "type='number' inputmode='decimal' min='1' max='100' step='any'" ) : "" ) +
				wizard.accuracyHtml();
		}
	} else {
		html += OSApp.IrrigationExt.notice( _( "This controller firmware does not know the substrate curves yet. The moisture sensor of the SMT100 with its factory calibration for mineral soil is created instead. The substrate curves come with a newer firmware." ), "irx-warn" );
	}

	if ( started ) {
		html += "<ul class='swz-log'>" +
				wizard.logItem( "moist", ext.esc( state.names.moist ) + " (" + _( "No." ) + " " + state.nr.moist + ")" +
					( state.type70 ? " · " + wizard.substrateName( state.sub ) : "" ) ) +
				wizard.logItem( "mread", _( "Check the measurement" ) ) +
			"</ul>" +
			( state.done.mread ? "<div class='csm-info swz-reading'><b>" + wizard.readingText( "moist" ) + "</b></div>" : "" );
	}
	html += "</section>" + wizard.errorHtml();

	if ( state.error ) {
		more = "<a href='#' class='csm-btn swz-retry'>" + _( "Try again" ) + "</a>" +
			( state.error.part === "mread" ? "<a href='#' class='csm-btn swz-skip'>" + _( "Continue anyway" ) + "</a>" : "" );
	}
	if ( !started ) {
		return html + wizard.buttonsHtml( _( "Create substrate moisture sensor" ), "swz-moist" );
	}
	return html + wizard.buttonsHtml( state.done.mread ? _( "Next" ) : "", "swz-to4", more );
};

OSApp.SensorWizard.tableHtml = function() {
	var _ = OSApp.Language._,
		wizard = OSApp.SensorWizard,
		ext = OSApp.IrrigationExt,
		state = wizard._state,
		zones = state.cg && Array.isArray( state.cg.zones ) ? state.cg.zones : [],
		taken = zones.map( function( zone ) {
			return zone.sid;
		} ),
		zoneOptions = "",
		stationOptions, html, i;

	html = "<section class='csm-card'>" +
		"<div class='csm-head'><h2>" + _( "Assign to a table" ) + "</h2></div>";

	if ( state.cg === null ) {
		return html + "<p class='csm-text'>" + _( "Loading ..." ) + "</p></section>" + wizard.buttonsHtml( "", "" );
	}
	if ( state.cg === false ) {
		return html + "<p class='csm-text'>" + _( "This controller has no crop steering, or it did not answer. The sensors are ready; you can assign them later in the crop steering setup." ) + "</p></section>" +
			wizard.buttonsHtml( _( "Finish" ), "swz-assign" );
	}

	for ( i = 0; i < zones.length; i++ ) {
		zoneOptions += "<option value='" + zones[ i ].sid + "'" + ( state.assign.mode === "zone" && zones[ i ].sid === state.assign.sid ? " selected='selected'" : "" ) + ">" +
			ext.stationName( zones[ i ].sid ) + " (" + _( "so far:" ) + " " + ext.sensorName( zones[ i ].sn ) + ")</option>";
	}
	stationOptions = ext.stationOptions( state.assign.mode === "new" ? state.assign.sid : -1, taken );

	html += "<p class='csm-text'>" + _( "The moisture sensor can be the VWC sensor of a crop steering table now." ) + " " +
			ext.esc( state.names.moist ) + " (" + _( "No." ) + " " + state.nr.moist + ")</p>" +
		( zones.length ? wizard.radioHtml( "swz-assign-mode", "zone", state.assign.mode, _( "Existing table" ), _( "The table gets this sensor instead of its present one." ) ) +
			( state.assign.mode === "zone" ? "<label class='swz-field'><span>" + _( "Grow table" ) + "</span><select data-role='none' class='swz-zone'>" + zoneOptions + "</select></label>" : "" ) : "" ) +
		( stationOptions ? wizard.radioHtml( "swz-assign-mode", "new", state.assign.mode, _( "New table" ), _( "With the default values of the setup: P1 from 8:00, P2 from 11:00, end 16:00, target 45 %." ) ) +
			( state.assign.mode === "new" ? "<label class='swz-field'><span>" + _( "Station" ) + "</span><select data-role='none' class='swz-station'>" + stationOptions + "</select></label>" +
				"<p class='csm-hint'>" + _( "Do not put a steered station into a program as well. Without a valid VWC reading no shot is given." ) + "</p>" : "" ) : "" ) +
		wizard.radioHtml( "swz-assign-mode", "none", state.assign.mode, _( "Do not assign" ), _( "The sensors stay as they are; assign them later in the setup." ) ) +
		( !state.cg.en && state.assign.mode !== "none" ? "<label class='csm-check'><input type='checkbox' data-role='none' class='swz-enable'" + ( state.enable ? " checked='checked'" : "" ) + ">" +
			"<span>" + _( "Switch crop steering on" ) + "<small>" + _( "It is switched off on the controller: without it there are no shots." ) + "</small></span></label>" : "" ) +
		"</section>" + wizard.errorHtml();

	return html + wizard.buttonsHtml( state.assign.mode === "none" ? _( "Finish" ) : _( "Save and finish" ), "swz-assign" );
};

OSApp.SensorWizard.summaryHtml = function() {
	var _ = OSApp.Language._,
		wizard = OSApp.SensorWizard,
		state = wizard._state,
		row = function( label, value ) {
			return "<div class='irx-kv'><span>" + label + "</span><b>" + value + "</b></div>";
		},
		list = wizard.createdList(),
		rows = "",
		i;

	for ( i = 0; i < list.length; i++ ) {
		rows += row( _( "Sensor" ), list[ i ] );
	}

	return "<section class='csm-card swz-summary'>" +
		"<div class='csm-head'><h2>" + _( "Sensor is set up" ) + "</h2></div>" +
		row( _( "Address on the RS485 bus" ), wizard.finalAddress( state ) ) +
		rows +
		( state.done.moist && state.type70 ? row( _( "Substrate" ), wizard.substrateName( state.sub ) ) : "" ) +
		row( _( "Crop steering table" ), state.table || _( "not assigned" ) ) +
		( state.reading.moist ? "<div class='csm-info swz-reading'><b>" + wizard.readingText( "moist" ) + "</b></div>" : "" ) +
		"</section>" +
		"<a href='#' class='csm-btn csm-btn-main swz-goto' data-hash='#cropsteering-main'>" + _( "To crop steering" ) + "</a>" +
		"<a href='#' class='csm-btn swz-goto' data-hash='#cropsteering'>" + _( "Set up tables and phases" ) + "</a>" +
		"<a href='#' class='csm-btn swz-again'>" + _( "Set up another sensor" ) + "</a>" +
		"<a href='#' class='csm-link swz-goto' data-hash='#analogsensorconfig'>" + _( "To the sensor list" ) + "</a>";
};

OSApp.SensorWizard.render = function( page ) {
	var wizard = OSApp.SensorWizard,
		state = wizard._state,
		builders = { 1: wizard.addressHtml, 2: wizard.sensorsHtml, 3: wizard.substrateHtml, 4: wizard.tableHtml, 5: wizard.summaryHtml };

	if ( !state ) {
		return;
	}
	page.find( ".irx-body" ).html( ( state.step < 5 ? wizard.stepsHtml() : "" ) + builders[ state.step ]() );
};

// ============================================================================
// Events
// ============================================================================

// Take over what is typed on the page
OSApp.SensorWizard.readForm = function( page ) {
	var wizard = OSApp.SensorWizard,
		ext = OSApp.IrrigationExt,
		state = wizard._state,
		field = function( cls ) {
			return page.find( "." + cls );
		},
		value;

	if ( state.step === 1 ) {
		if ( field( "swz-name" ).length ) {
			state.name = String( field( "swz-name" ).val() || "" ).trim();
		}
		state.way = page.find( "input[name='swz-way']:checked" ).val() || state.way;
		if ( page.find( "input[name='swz-action']" ).length ) {
			state.action = page.find( "input[name='swz-action']:checked" ).val() || state.action;
		}
		if ( field( "swz-target" ).length ) {
			state.target = wizard.parseAddress( field( "swz-target" ).val() );
		}
		if ( field( "swz-current" ).length ) {
			state.current = wizard.parseAddress( field( "swz-current" ).val() );
		}
		if ( field( "swz-alone" ).length ) {
			state.alone = field( "swz-alone" ).is( ":checked" );
		}
	} else if ( state.step === 3 ) {
		if ( field( "swz-sub" ).length ) {
			state.sub = parseInt( field( "swz-sub" ).val(), 10 );
		}
		if ( field( "swz-edry" ).length ) {
			value = ext.parseNum( field( "swz-edry" ).val() );
			state.edry = value === null ? NaN : value;
			value = ext.parseNum( field( "swz-por" ).val() );
			state.por = value === null ? NaN : value;
		}
	} else if ( state.step === 4 ) {
		value = page.find( "input[name='swz-assign-mode']:checked" ).val() || state.assign.mode;
		if ( value !== state.assign.mode ) {

			// Another kind of table: the station picked before does not apply
			state.assign = { mode: value, sid: null };
		}
		if ( state.assign.mode === "zone" && field( "swz-zone" ).length ) {
			state.assign.sid = parseInt( field( "swz-zone" ).val(), 10 );
		} else if ( state.assign.mode === "new" && field( "swz-station" ).length ) {
			state.assign.sid = parseInt( field( "swz-station" ).val(), 10 );
		}
		if ( field( "swz-enable" ).length ) {
			state.enable = field( "swz-enable" ).is( ":checked" );
		}
	}
};

// Leave the assistant. With sensors already created the user decides what happens to them.
OSApp.SensorWizard.cancel = function( page ) {
	var _ = OSApp.Language._,
		wizard = OSApp.SensorWizard,
		state = wizard._state,
		leave = function() {
			state.finished = true;
			OSApp.UIDom.goBack();
		};

	if ( state.busy ) {
		return;
	}
	if ( !state.created.length || state.finished ) {
		leave();
		return;
	}

	OSApp.MainFunctions.ask( {
		title: _( "Leave the sensor assistant?" ),
		text: _( "These sensors have already been created:" ) + "<br>" + wizard.createdList().join( "<br>" ) +
			( state.done.addr && wizard.addressMode( state ) !== "keep" ? "<br><br>" + _( "The address of the sensor stays as it was set:" ) + " " + state.target : "" ),
		buttons: [
			{ value: "delete", text: _( "Delete the created sensors" ), cls: "ui-btn-b" },
			{ value: "keep", text: _( "Keep the sensors and leave" ) },
			{ value: "cancel", text: _( "Continue the assistant" ) }
		]
	} ).then( function( answer ) {
		if ( answer === "keep" ) {
			leave();
		} else if ( answer === "delete" ) {
			wizard.removeCreated().then( leave, function( reply ) {
				OSApp.IrrigationExt.showFailure( reply );
				wizard.render( page );
			} );
		}
	} );
};

OSApp.SensorWizard.removeCreated = function() {
	var wizard = OSApp.SensorWizard,
		state = wizard._state,
		nrs = state.created.map( function( kind ) {
			return state.nr[ kind ];
		} ).reverse();

	$.mobile.loading( "show" );
	return wizard.deleteSensors( nrs ).then( function() {
		$.mobile.loading( "hide" );
		state.created = [];
		state.done = {};
	} );
};

// The page was left some other way with sensors created and the assistant not
// finished: say which ones exist and offer to delete them
OSApp.SensorWizard.leftBehind = function() {
	var _ = OSApp.Language._,
		wizard = OSApp.SensorWizard,
		state = wizard._state;

	if ( !state || state.finished || !state.created.length ) {
		return;
	}
	state.finished = true;

	setTimeout( function() {
		OSApp.MainFunctions.ask( {
			title: _( "The sensor assistant was left" ),
			text: _( "These sensors have already been created:" ) + "<br>" + wizard.createdList().join( "<br>" ),
			buttons: [
				{ value: "keep", text: _( "Keep the sensors" ), cls: "ui-btn-b" },
				{ value: "delete", text: _( "Delete the created sensors" ) }
			]
		} ).then( function( answer ) {
			if ( answer === "delete" ) {
				wizard.removeCreated().fail( OSApp.IrrigationExt.showFailure );
			}
		} );
	}, 600 );
};

OSApp.SensorWizard.bindEvents = function( page ) {
	var wizard = OSApp.SensorWizard,
		rerender = function() {
			wizard.readForm( page );
			wizard._state.error = null;
			wizard.render( page );
		};

	page.on( "change", "input[type='radio'], .swz-sub", rerender );

	page.on( "click", ".swz-create", function() {
		var state = wizard._state,
			code;

		wizard.readForm( page );
		code = wizard.checkAddressStep( state, wizard.foreignSensors( OSApp.IrrigationExt.getSensors(), state ) );
		if ( code ) {
			state.error = { part: "form", text: wizard.checkMessage( code ) };
			wizard.render( page );
		} else {
			state.error = null;
			wizard.runCreate( page );
		}
		return false;
	} );

	// Back to the first step after the address work failed: what was found
	// out about the bus is asked again
	page.on( "click", ".swz-back", function() {
		var state = wizard._state;

		state.error = null;
		state.step = 1;
		state.found = null;
		delete state.done.find;
		delete state.done.free;
		wizard.render( page );
		return false;
	} );

	page.on( "click", ".swz-retry", function() {
		var state = wizard._state,
			part = state.error ? state.error.part : "";

		state.error = null;
		if ( state.step === 2 ) {
			wizard.runCreate( page );
		} else if ( state.step === 3 ) {
			wizard.runMoisture( page );
		} else if ( part === "assign" ) {
			wizard.runAssign( page );
		}
		return false;
	} );

	page.on( "click", ".swz-skip, .swz-to3, .swz-to4", function() {
		var state = wizard._state;

		if ( state.busy ) {
			return false;
		}
		state.error = null;
		if ( state.step === 2 ) {
			state.step = 3;
			wizard.render( page );
		} else {
			wizard.loadTables( page );
		}
		window.scrollTo( 0, 0 );
		return false;
	} );

	page.on( "click", ".swz-moist", function() {
		var state = wizard._state,
			code;

		wizard.readForm( page );
		code = wizard.checkSubstrate( state );
		if ( code ) {
			state.error = { part: "form", text: wizard.checkMessage( code ) };
			wizard.render( page );
		} else {
			wizard.runMoisture( page );
		}
		return false;
	} );

	page.on( "click", ".swz-assign", function() {
		wizard.readForm( page );
		wizard.runAssign( page );
		window.scrollTo( 0, 0 );
		return false;
	} );

	page.on( "click", ".swz-cancel", function() {
		wizard.cancel( page );
		return false;
	} );

	page.on( "click", ".swz-goto", function() {
		OSApp.UIDom.changePage( $( this ).data( "hash" ) );
		return false;
	} );

	page.on( "click", ".swz-again", function() {
		wizard.start( page, { tables: wizard._state.cg && Array.isArray( wizard._state.cg.zones ) ? wizard._state.cg.zones.length : 0 } );
		window.scrollTo( 0, 0 );
		return false;
	} );
};

// Begin with a fresh state: the sensor list for the free address, then what the firmware can do
OSApp.SensorWizard.start = function( page, options ) {
	var wizard = OSApp.SensorWizard;

	$.mobile.loading( "show" );
	wizard.reloadSensors().then( function() {
		wizard._state = wizard.newState( options );
		$.mobile.loading( "hide" );
		wizard.render( page );
		wizard.detect().then( function() {
			if ( wizard._state.step === 1 && page.hasClass( "ui-page-active" ) ) {
				wizard.readForm( page );
				wizard.render( page );
			}
		} );
	} );
};

// Open the assistant. options: { sid } station of the table the sensor is meant for
OSApp.SensorWizard.open = function( options ) {
	OSApp.SensorWizard._options = options || null;
	OSApp.UIDom.changePage( "#" + OSApp.SensorWizard.PAGE_ID );
};

OSApp.SensorWizard.displayPage = function() {
	var _ = OSApp.Language._,
		wizard = OSApp.SensorWizard,
		options = wizard._options || {},
		page = $( "<div data-role='page' id='" + wizard.PAGE_ID + "' class='irx-page swz-page'>" +
				"<div class='ui-content' role='main'><div class='irx-body csm swz'></div></div>" +
			"</div>" );

	wizard._options = null;
	wizard._state = null;
	OSApp.IrrigationExt.stopTimer();

	OSApp.UIDom.changeHeader( {
		title: _( "Sensor Assistant" ),
		leftBtn: {
			icon: "carat-l",
			text: _( "Back" ),
			class: "ui-toolbar-back-btn",
			on: function() {
				if ( wizard._state ) {
					wizard.cancel( page );
				} else {
					OSApp.UIDom.goBack();
				}
			}
		}
	} );

	wizard.bindEvents( page );

	page.one( "pagehide", function() {
		wizard.leftBehind();
		page.detach();
	} );

	$( "#" + wizard.PAGE_ID ).remove();
	$.mobile.pageContainer.append( page );
	$.mobile.pageContainer.pagecontainer( "change", page );

	// The number of tables gives the suggested name
	OSApp.IrrigationExt.request( "cg" ).then( function( data ) {
		options.tables = Array.isArray( data.zones ) ? data.zones.length : 0;
	} ).always( function() {
		wizard.start( page, options );
	} );
};
