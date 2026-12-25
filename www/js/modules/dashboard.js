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

// Configure module
var OSApp = OSApp || {};
OSApp.Dashboard = OSApp.Dashboard || {};

OSApp.Dashboard.displayPage = function() {
	// Display the home dasbhoard main view
	var cards, siteSelect, currentSite, i, sites;
	var content = '<div data-role="page" id="sprinklers">' +
			'<div class="ui-panel-wrapper">' +
				'<div class="ui-content" role="main">' +
					'<div class="ui-grid-a ui-body ui-corner-all info-card noweather">' +
						'<div class="ui-block-a center">' +
							'<div id="weather" class="pointer"></div>' +
							'<div id="restr-active" class="pointer settings-weather' + (( OSApp.currentSession.controller.settings?.wtrestr || 0 > 0 ) ? '' : ' hidden') + '">' +
								'<span class="bold blue-text">' + OSApp.Language._("Weather Restriction Active") + '</span>' +
							'</div>' +
						'</div>' +
						'<div class="ui-block-b center settings-weather home-info pointer">' +
							'<div class="sitename bold"></div>' +
							'<div id="clock-s" class="nobr"></div>' +
							'<div id="water-level">' +
								OSApp.Language._("Water Level") + ': <span class="waterlevel"></span>%' +
							'</div>' +
						'</div>' +
					'</div>' +
					'<div id="os-program-show" class="card-group center"></div>' +
					'<div id="os-stations-list" class="card-group center"></div>' +
					'<div id="os-sensor-show" class="card-group center"></div>' +
				'</div>' +
			'</div>' +
		'</div>';

	var page = $(content),
		zigbeeBatteryRefreshPending = false,
		normalizeZigbeeIeeeForCard = function( value ) {
			var ieee = String( value || "" ).toLowerCase();

			if ( ieee.indexOf( "0x" ) === 0 ) {
				ieee = ieee.substring( 2 );
			}

			ieee = ieee.replace( /[^0-9a-f]/g, "" );
			while ( ieee.length < 16 ) { ieee = "0" + ieee; }

			return ieee.substring( 0, 16 ).toUpperCase();
		},
		ieeeToBigInt = function( value ) {
			if ( !value ) {
				return null;
			}
			try {
				return BigInt( "0x" + value );
			} catch ( _err ) {
				void _err;
				return null;
			}
		},
		isSameZigbeeIeee = function( a, b ) {
			var na = normalizeZigbeeIeeeForCard( a );
			var nb = normalizeZigbeeIeeeForCard( b );
			var va, vb;

			if ( !na || !nb ) {
				return false;
			}
			if ( na === nb ) {
				return true;
			}

			// Legacy compatibility: some older station entries can be shifted by one byte.
			va = ieeeToBigInt( na );
			vb = ieeeToBigInt( nb );
			if ( va === null || vb === null ) {
				return false;
			}

			return ( va >> 8n ) === vb || ( vb >> 8n ) === va;
		},
		getZigbeeStationBatteryPercent = function( sid ) {
			var specialEntry, specialType, stationData, stationIeee, sensors, i, sensor, sensorIeee, batteryPercent;

			if ( !OSApp.Stations.isSpecial( sid ) || !OSApp.Analog || !OSApp.Analog.Constants || !OSApp.Analog.getBatteryPercent ) {
				return null;
			}

			specialEntry = OSApp.currentSession.controller.special && OSApp.currentSession.controller.special[ sid ];
			specialType = specialEntry ? parseInt( specialEntry.st, 10 ) : 0;
			if ( specialType !== 9 ) {
				return null;
			}

			stationData = OSApp.Stations.parseZigbeeStationData( specialEntry && specialEntry.sd ? specialEntry.sd : "" );
			stationIeee = normalizeZigbeeIeeeForCard( stationData.ieee );
			if ( stationIeee === "0000000000000000" ) {
				return null;
			}

			sensors = OSApp.Analog.analogSensors;
			if ( sensors instanceof Array && sensors.length > 0 ) {
				for ( i = 0; i < sensors.length; i++ ) {
					sensor = sensors[ i ] || {};
					if ( parseInt( sensor.type, 10 ) !== OSApp.Analog.Constants.SENSOR_ZIGBEE ) {
						continue;
					}

					sensorIeee = normalizeZigbeeIeeeForCard( sensor.device_ieee || sensor.zb_ieee_ref || sensor.ieee || sensor.ieee_addr );
					if ( isSameZigbeeIeee( sensorIeee, stationIeee ) ) {
						batteryPercent = OSApp.Analog.getBatteryPercent( sensor.battery );
						if ( batteryPercent !== null ) {
							return batteryPercent;
						}
					}
				}
			}

			if ( typeof OSApp.ESP32Mode === "undefined" ) {
				OSApp.ESP32Mode = {};
			}

			if ( OSApp.ESP32Mode && typeof OSApp.ESP32Mode.isZigbeeSupported === "function" && OSApp.ESP32Mode.isZigbeeSupported() ) {
				if ( !OSApp.ESP32Mode.cachedDevices && !OSApp.ESP32Mode.fetchingDevices ) {
					OSApp.ESP32Mode.fetchingDevices = true;
					OSApp.Firmware.sendToOS( "/zg?pw=", "json" ).done( function( data ) {
						OSApp.ESP32Mode.fetchingDevices = false;
						if ( data && data.result === 1 && data.devices ) {
							OSApp.ESP32Mode.cachedDevices = data.devices;
							$( "html" ).trigger( "datarefresh" );
						}
					} ).fail( function() {
						OSApp.ESP32Mode.fetchingDevices = false;
					} );
				}
			}

			if ( OSApp.ESP32Mode.cachedDevices && OSApp.ESP32Mode.cachedDevices.length > 0 ) {
				for ( i = 0; i < OSApp.ESP32Mode.cachedDevices.length; i++ ) {
					var dev = OSApp.ESP32Mode.cachedDevices[ i ];
					if ( !dev || !dev.ieee ) {
						continue;
					}
					var devIeee = normalizeZigbeeIeeeForCard( dev.ieee );
					if ( isSameZigbeeIeee( devIeee, stationIeee ) ) {
						if ( dev.battery !== undefined && dev.battery !== 255 ) {
							batteryPercent = OSApp.Analog.getBatteryPercent( dev.battery );
							if ( batteryPercent !== null ) {
								return batteryPercent;
							}
						}
					}
				}
			}

			if ( !( sensors instanceof Array ) || sensors.length === 0 ) {
				if ( !zigbeeBatteryRefreshPending && OSApp.Analog && typeof OSApp.Analog.updateAnalogSensor === "function" ) {
					zigbeeBatteryRefreshPending = true;
					OSApp.Analog.updateAnalogSensor( function() {
						zigbeeBatteryRefreshPending = false;
						$( "html" ).trigger( "datarefresh" );
					} );
				}
			}

			return null;
		},
		getZigbeeIconStateClass = function( sid ) {
			var zigbeeStatus = OSApp.currentSession.controller.zigbeeStationStatus || [];
			var statusCode = parseInt( zigbeeStatus[ sid ], 10 );

			if ( isNaN( statusCode ) ) {
				return "zigbee-off";
			}

			// zst codes from the firmware: 0 idle, 1 command pending (not yet
			// confirmed by the device), 2 failed, 3 confirmed on, 4 confirmed on
			// with another command pending.
			if ( statusCode === 2 ) {
				return "zigbee-error";
			}

			if ( statusCode === 3 || statusCode === 4 ) {
				return "zigbee-on";
			}

			if ( statusCode === 1 ) {
				return "zigbee-wait";
			}

			return "zigbee-off";
		},
		addTimer = function( station, rem ) {
			var existing = OSApp.uiState.timers[ "station-" + station ];
			if ( existing && Math.abs( existing.val - rem ) <= 5 ) {
				return;
			}
			OSApp.uiState.timers[ "station-" + station ] = {
				val: rem,
				station: station,
				update: function() {
					page.find( "#countdown-" + station ).text( "(" + OSApp.Dates.sec2hms( this.val ) + " " + OSApp.Language._( "remaining" ) + ")" );
				},
				done: function() {
					page.find( "#countdown-" + station ).parent( "p" ).empty().siblings( ".station-status" ).removeClass( "on" ).addClass( "off" );
				}
			};
		},
		addCard = function( sid ) {
			var isScheduled = OSApp.Stations.getPID( sid ) > 0,
				isRunning = OSApp.Stations.isRunning( sid );

			var pname = isScheduled ? OSApp.Programs.pidToName( OSApp.Stations.getPID( sid ) ) : "",
				rem = OSApp.Stations.getRemainingRuntime( sid ),
				qPause = OSApp.Supported.pausing() && OSApp.StationQueue.isPaused(),
				hasImage = sites[ currentSite ].images[ sid ] ? true : false,
				zigbeeBatteryPercent = getZigbeeStationBatteryPercent( sid );

			if ( isRunning && rem > 0 ) {
				addTimer( sid, rem );
			}

			// Group card settings visually
			cards += "<div data-station='" + sid + "' class='ui-corner-all card" +
				( OSApp.Stations.isDisabled( sid ) ? " station-hidden' style='display:none" : "" ) + "'>";

			cards += "<div class='ui-body ui-body-a center'>";

			cards += "<img src='" + ( hasImage ? "data:image/jpeg;base64," + sites[ currentSite ].images[ sid ] : OSApp.UIDom.getAppURLPath() + "img/placeholder.png" ) + "' />";


			cards += "<p class='station-name center inline-icon' id='station_" + sid + "'>" + OSApp.Utils.htmlEscape( OSApp.Stations.getName( sid ) ) + "</p>";
			cards += "<span class='bno-border ui-btn ui-btn-icon-notext ui-corner-all card-icon station-status " +
				( isRunning ? "on" : ( isScheduled ? "wait" : "off" ) ) + "'></span>";

			var specIconClass = "ui-icon-wifi";
			if ( OSApp.Stations.isSpecial( sid ) ) {
				var stObj = OSApp.currentSession.controller.special && OSApp.currentSession.controller.special[ sid ];
				var specialType = stObj ? parseInt( stObj.st, 10 ) : 0;
				if ( specialType === 7 ) {
					specIconClass = "ui-icon-rs485";
				} else if ( specialType === 8 ) {
					specIconClass = "ui-icon-gardena";
				} else if ( specialType === 9 ) {
					specIconClass = "ui-icon-zigbee";
				}
			}

			cards += "<span class='btn-no-border ui-btn ui-btn-icon-notext " + specIconClass + " card-icon special-station " +
				( OSApp.Stations.isSpecial( sid ) ? ( specIconClass === "ui-icon-zigbee" ? getZigbeeIconStateClass( sid ) : "" ) : "hidden" ) + "'></span>";
			cards += "<span class='zigbee-station-battery card-icon " + ( zigbeeBatteryPercent === null ? "hidden" : "" ) + "'>" +
				( zigbeeBatteryPercent === null ? "" : OSApp.Analog.renderBatteryIcon( zigbeeBatteryPercent, false ) ) +
				"</span>";

			if ( OSApp.Supported.groups() ) {
				cards += "<span class='btn-no-border ui-btn card-icon station-gid " + ( OSApp.Stations.isMaster( sid ) ? "hidden" : "" ) +
					"'>" + OSApp.Groups.mapGIDValueToName( OSApp.Stations.getGIDValue( sid ) ) + "</span>";
			}

			cards += "<span class='btn-no-border ui-btn " + ( ( OSApp.Stations.isMaster( sid ) ) ? "ui-icon-master" : "ui-icon-gear" ) +
				" card-icon ui-btn-icon-notext station-settings' data-station='" + sid + "' id='attrib-" + sid + "' " +
				( OSApp.Supported.master( OSApp.Constants.options.MASTER_STATION_1 ) ? ( "data-um='" + ( OSApp.StationAttributes.getMasterOperation( sid, OSApp.Constants.options.MASTER_STATION_1 ) ) + "' " ) : "" ) +
				( OSApp.Supported.master( OSApp.Constants.options.MASTER_STATION_2 ) ? ( "data-um2='" + ( OSApp.StationAttributes.getMasterOperation( sid, OSApp.Constants.options.MASTER_STATION_2 ) ) + "' " ) : "" ) +
				( OSApp.Supported.ignoreRain() ? ( "data-ir='" + ( OSApp.StationAttributes.getIgnoreRain( sid ) ) + "' " ) : "" ) +
				( OSApp.Supported.ignoreSensor( OSApp.Constants.options.IGNORE_SENSOR_1 ) ? ( "data-sn1='" + ( OSApp.StationAttributes.getIgnoreSensor( sid, OSApp.Constants.options.IGNORE_SENSOR_1 ) ) + "' " ) : "" ) +
				( OSApp.Supported.ignoreSensor( OSApp.Constants.options.IGNORE_SENSOR_2 ) ? ( "data-sn2='" + ( OSApp.StationAttributes.getIgnoreSensor( sid, OSApp.Constants.options.IGNORE_SENSOR_2 ) ) + "' " ) : "" ) +
				( OSApp.Supported.actRelay() ? ( "data-ar='" + ( OSApp.StationAttributes.getActRelay( sid ) ) + "' " ) : "" ) +
				( OSApp.Supported.disabled() ? ( "data-sd='" + ( OSApp.StationAttributes.getDisabled( sid ) ) + "' " ) : "" ) +
				( OSApp.Supported.sequential() ? ( "data-us='" + ( OSApp.StationAttributes.getSequential( sid ) ) + "' " ) : "" ) +
				( OSApp.Supported.special() ? ( "data-hs='" + ( OSApp.StationAttributes.getSpecial( sid ) ) + "' " ) : "" ) +
				( OSApp.Supported.groups() ? ( "data-gid='" + OSApp.Stations.getGIDValue( sid ) + "' " ) : "" ) +
				"></span>";

			if ( !OSApp.Stations.isMaster( sid ) ) {
				if ( isScheduled || isRunning ) {

					// Generate status line for station
					cards += "<p class='rem center'>" + ( isRunning ? OSApp.Language._( "Running" ) + " " + pname : OSApp.Language._( "Scheduled" ) + " " +
						( OSApp.Stations.getStartTime( sid ) ? OSApp.Language._( "for" ) + " " + OSApp.Dates.dateToString( new Date( OSApp.Stations.getStartTime( sid ) * 1000 ) ) : pname ) );

					if ( rem > 0 ) {

						// Show the remaining time if it's greater than 0
						cards += " <span id=" + ( qPause ? "'pause" : "'countdown-" ) + sid + "' class='nobr'>(" + OSApp.Dates.sec2hms( rem ) + " " + OSApp.Language._( "remaining" ) + ")</span>";
					}
					cards += "</p>";
				}
			}

			// Add sequential group divider and close current card group
			cards += "</div><hr style='display:none' class='content-divider'" +
				( OSApp.Supported.groups() ? "divider-gid=" + OSApp.Stations.getGIDValue( sid ) : "" ) + "></div>";

		},
		showAttributes = function() {
			$( "#stn_attrib" ).popup( "destroy" ).remove();

			var button = $( this ),
				sid = button.data( "station" ),
				name = button.siblings( "[id='station_" + sid + "']" ),
				refreshStationAttribLayout = function() {
					// Recalculate popup position/size after dynamic content changes.
					setTimeout( function() {
						try {
							select.popup( "reposition", { positionTo: "window" } );
						} catch ( e ) { void e; }

						try {
							var popupContainer = select.closest( ".ui-popup-container" );
							if ( popupContainer && popupContainer.length ) {
								popupContainer.scrollTop( 0 );
							}
						} catch ( e2 ) { void e2; }
					}, 0 );
				},
				normalizeZigbeeIeee = function( value ) {
					var ieee = String( value || "" ).toLowerCase();

					if ( ieee.indexOf( "0x" ) === 0 ) {
						ieee = ieee.substring( 2 );
					}

					ieee = ieee.replace( /[^0-9a-f]/g, "" );

					while ( ieee.length < 16 ) { ieee = "0" + ieee; }

					return ieee.substring( 0, 16 ).toUpperCase();
				},
				showSpecialOptions = function( value ) {
					var opts = select.find( "#specialOpts" ),
						data = OSApp.currentSession.controller.special && Object.prototype.hasOwnProperty.call(OSApp.currentSession.controller.special,  sid ) ? OSApp.currentSession.controller.special[ sid ].sd : "",
						type  = OSApp.currentSession.controller.special && Object.prototype.hasOwnProperty.call(OSApp.currentSession.controller.special,  sid ) ? OSApp.currentSession.controller.special[ sid ].st : 0;

					opts.empty();

					if ( value === 0 ) {
						opts.append(
							"<p class='special-desc center small'>" +
							OSApp.Language._( "Select the station type using the dropdown selector above and configure the station properties." ) +
							"</p>"
						).enhanceWithin();
					} else if ( value === 1 ) {
						data = ( type === value ) ? data : "0000000000000000";

						opts.append(
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "RF Code" ) + ":</div>" +
							"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='rf-code' required='true' type='text' value='" + data + "'>"
						).enhanceWithin();
					} else if ( value === 2 ) {
						data = OSApp.Stations.parseRemoteStationData( ( type === value ) ? data : "00000000005000" );

						opts.append(
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Remote Address" ) + ":</div>" +
							"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='remote-address' required='true' type='text' placeholder='0.0.0.0' value='" + data.ip + "'>" +
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Remote Port" ) + ":</div>" +
							"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='remote-port' required='true' type='number' placeholder='80' min='0' max='65535' value='" + data.port + "'>" +
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Remote Station" ) + ":</div>" +
							"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='remote-station' required='true' type='number' min='1' max='200' placeholder='1' value='" + ( data.station + 1 ) + "'>"
						).enhanceWithin();
					} else if ( value === 6 ) {
						data = OSApp.Stations.parseRemoteStationData( ( type === value ) ? data : "OT000000000000000000000000000000,00" );
						opts.append(
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Remote OTC Token" ) + ":</div>" +
							"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='remote-otc' required='true' type='text' pattern='^OT[a-fA-F0-9]{30}$' value='" + data.otc + "'>" +
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Remote Station" ) + ":</div>" +
							"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='remote-station' required='true' type='number' min='1' max='200' placeholder='1' value='" + ( data.station + 1 ) + "'>"
						).enhanceWithin();

					} else if ( value === 3 ) {

						// Extended special station model to support GPIO stations
						// Special data for GPIO Station is three bytes of ascii decimal (not hex)
						// First two bytes are zero padded GPIO pin number (default GPIO05)
						// Third byte is either 0 or 1 for active low (GND) or high (+5V) relays (default 1 for HIGH)
						// Restrict selection to GPIO pins available on the RPi R2.
						var gpioPin = 5, activeState = 1, freePins = [ ], sel;

						if ( OSApp.currentSession.controller.settings.gpio ) {
							freePins = OSApp.currentSession.controller.settings.gpio;
						} else if ( OSApp.Firmware.getHWVersion() === "OSPi" ) {
							freePins = [ 5, 6, 7, 8, 9, 10, 11, 12, 13, 16, 18, 19, 20, 21, 23, 24, 25, 26 ];
						} else if ( OSApp.Firmware.getHWVersion() === "2.3" ) {
							freePins = [ 2, 10, 12, 13, 14, 15, 18, 19 ];
						}

						if ( type === value ) {
							data = data.split( "" );
							gpioPin = parseInt( data[ 0 ] + data[ 1 ] );
							activeState = parseInt( data[ 2 ] );
						}

						if ( freePins.length ) {
							sel = "<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "GPIO Pin" ) + ":</div>" +
								"<select class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='gpio-pin'>";
							for ( var i = 0; i < freePins.length; i++ ) {
								sel += "<option value='" + freePins[ i ] + "' " + ( freePins[ i ] === gpioPin ? "selected='selected'" : "" ) + ">" + freePins[ i ];
							}
							sel += "</select>";
						} else {
							sel = "";
						}

						sel += "<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Active State" ) + ":</div>" +
							"<select class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='active-state'>" +
							"<option value='1' " + ( activeState === 1 ? "selected='selected'" : "" ) + ">" + OSApp.Language._( "HIGH" ) +
							"<option value='0' " + ( activeState === 0 ? "selected='selected'" : "" ) + ">" + OSApp.Language._( "LOW" ) +
							"</select>";

						opts.append( sel ).enhanceWithin();
					} else if ( value === 4 || value === 5 ) {
						data = ( type === value ) ? data.split( "," ) : ( value === 4 ? [ "server", "80", "On", "Off" ] : [ "server", "443", "On", "Off" ] );

						opts.append(
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Server Name" ) + ":</div>" +
							"<input class='center  validate-length' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='http-server' required='true' type='text' value='" + data[ 0 ] + "'>" +
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Server Port" ) + ":</div>" +
							"<input class='center  validate-length' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='http-port' required='true' type='number' min='0' max='65535' value='" + parseInt( data[ 1 ] ) + "'>" +
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "On Command" ) + ":</div>" +
							"<input class='center validate-length' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='http-on' required='true' type='text' value='" + data[ 2 ] + "'>" +
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Off Command" ) + ":</div>" +
							"<input class='center validate-length' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='http-off' required='true' type='text' value='" + data[ 3 ] + "'>" +
							"<div class='center smaller' id='character-tracking' style='color:#999;'>" +
							"<p>" +	OSApp.Language._( "Note: There is a limit on the number of character used to configure this station type." ) + "</p>" +
							"<span>" + OSApp.Language._( "Characters remaining" ) + ": </span><span id='character-count'>placeholder</span>" +
							"</div>"
						).enhanceWithin();

						validateLength();
						$( ".validate-length" ).on( "input", validateLength );
					} else if (value === 7) { //RS485 Modbus Station
						data = OSApp.Stations.parseModbusStationData( ( type === value ) ? data : "00000000000000000600010006000000" );
						if (OSApp.Firmware.getHWVersion() === "OSPi") {
							opts.append(
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Device Index" ) + ":</div>" +
							"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='modbus-device' required='true' type='number' min='0' max='3' placeholder='0' value='" + data.device + "'>"
							);
						} else {
							opts.append(
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Device IP" ) + ":</div>" +
							"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='modbus-ip' required='true' type='text' pattern='^(?:[0-9]{1,3}.){3}[0-9]{1,3}$' value='" + data.ip + "'>" +
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Device Port" ) + ":</div>" +
							"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='modbus-port' required='true' type='number' placeholder='502' min='0' max='65535' value='" + data.port + "'>"
							);
						}
						opts.append(
						"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Address" ) + ":</div>" +
						"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='modbus-address' required='true' type='number' min='0' max='255' value='" + data.address + "'>" +
						"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Register On" ) + ":</div>" +
						"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='modbus-regon' required='true' type='text' pattern='^[0-9A-Fa-f]{4}$' value='" + data.regOn + "'>" +
						"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Data On" ) + ":</div>" +
						"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='modbus-dataon' required='true' type='text' pattern='^[0-9A-Fa-f]{4}$' value='" + data.dataOn + "'>" +
						"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Register Off" ) + ":</div>" +
						"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='modbus-regoff' required='true' type='text' pattern='^[0-9A-Fa-f]{4}$' value='" + data.regOff + "'>" +
						"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Data Off" ) + ":</div>" +
						"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='modbus-dataoff' required='true' type='text' pattern='^[0-9A-Fa-f]{4}$' value='" + data.dataOff + "'>"
						).enhanceWithin();
					} else if (value === 8) { // Gardena station
						data = ( type === value ) ? data : "0";
						opts.append(
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Gardena service index" ) + ":</div>" +
							"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='gardena-service' required='true' type='number' min='0' max='9999' value='" + parseInt( data, 10 ) + "'>" +
							"<div class='center smaller' style='margin-top:8px;'>" + OSApp.Language._( "Choose a valve service from the Gardena setup section." ) + "</div>"
						).enhanceWithin();
					} else if (value === 9) { // Zigbee Station
						data = OSApp.Stations.parseZigbeeStationData( ( type === value ) ? data : "000000000000000001000000000000000000" );
						var useZigbeeDeviceProfile = OSApp.ESP32Mode && OSApp.ESP32Mode.supportsZigBeeGatewayDeviceEditor && OSApp.ESP32Mode.supportsZigBeeGatewayDeviceEditor();
						var loadedDevices = [];

						var updateLogicalDevices = function( currentIeee, devicesList ) {
							var lSel = select.find( "#zigbee-logical-select" );
							if ( !lSel.length ) return;

							lSel.empty();

							var targetDev = null;
							if ( devicesList && devicesList.length ) {
								for ( var i = 0; i < devicesList.length; i++ ) {
									if ( normalizeZigbeeIeeeForCard( devicesList[ i ].ieee ) === normalizeZigbeeIeeeForCard( currentIeee ) ) {
										targetDev = devicesList[ i ];
										break;
									}
								}
							}

							if ( targetDev && targetDev.logical_devices && targetDev.logical_devices.length ) {
								var matchingFound = false;
								var epTarget = parseInt( select.find( "#zigbee-endpoint" ).val(), 10 ) || 1;
								var isTuyaTarget = parseInt( select.find( "#zigbee-use-tuya" ).val(), 10 ) || 0;
								var dpTarget = parseInt( select.find( "#zigbee-tuya-dp" ).val(), 10 ) || 0;

								for ( var li = 0; li < targetDev.logical_devices.length; li++ ) {
									var ld = targetDev.logical_devices[ li ];
									var ep = parseInt( ld.endpoint, 10 ) || 1;
									var isTuya = ld.control_mode === 1 ? 1 : 0;
									var dp = ( ld.value_dp !== undefined && ld.value_dp >= 0 ) ? ld.value_dp : ( ld.status_dp !== undefined && ld.status_dp >= 0 ? ld.status_dp : 0 );
									if ( dp < 0 ) dp = 0;

									var isSelected = ( ep === epTarget && isTuya === isTuyaTarget && dp === dpTarget );
									if ( isSelected ) matchingFound = true;

									var optionLabel = ld.name || ( "Logical " + ( li + 1 ) );
									var selAttr = isSelected ? " selected='selected'" : "";
									lSel.append( "<option value='" + ep + ":" + isTuya + ":" + dp + "' data-endpoint='" + ep + "' data-usetuya='" + isTuya + "' data-tuyadp='" + dp + "'" + selAttr + ">" + OSApp.Utils.htmlEscape( optionLabel ) + " (EP: " + ep + ( isTuya ? ( ", DP: " + dp ) : "" ) + ")</option>" );
								}

								// If no exact match was pre-selected, select the first option and update hidden inputs
								if ( !matchingFound ) {
									var firstOpt = lSel.find( "option" ).eq( 0 );
									if ( firstOpt.length ) {
										firstOpt.prop( "selected", true );
										var ep0 = firstOpt.data( "endpoint" ) || 1;
										var useTuya0 = firstOpt.data( "usetuya" ) || 0;
										var dp0 = firstOpt.data( "tuyadp" ) || 0;
										select.find( "#zigbee-endpoint" ).val( ep0 );
										select.find( "#zigbee-use-tuya" ).val( useTuya0 );
										select.find( "#zigbee-tuya-dp" ).val( dp0 );
									}
								}
							} else {
								if ( targetDev ) {
									var fallbackEp = parseInt( targetDev.endpoint, 10 ) || 1;
									lSel.append( "<option value='" + fallbackEp + ":0:0' data-endpoint='" + fallbackEp + "' data-usetuya='0' data-tuyadp='0' selected='selected'>" + OSApp.Language._( "Default endpoint" ) + " (EP: " + fallbackEp + ")</option>" );
									select.find( "#zigbee-endpoint" ).val( fallbackEp );
									select.find( "#zigbee-use-tuya" ).val( 0 );
									select.find( "#zigbee-tuya-dp" ).val( 0 );
								} else {
								lSel.append( "<option value='' disabled='disabled'>" + OSApp.Language._( "No logical devices" ) + "</option>" );
								}
							}

							try { lSel.selectmenu( "refresh", true ); } catch( e ) { void e; }
						};

						opts.append(
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Paired Zigbee Device" ) + ":</div>" +
							"<div style='margin-bottom: 5px;'>" +
							"<select class='center' data-corners='false' data-wrapper-class='tight ui-btn' id='zigbee-device-select'>" +
							"<option value=''>" + OSApp.Language._( "Loading paired devices..." ) + "</option>" +
							"</select>" +
							"</div>" +
							"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "IEEE Address" ) + ":</div>" +
							"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='zigbee-ieee' required='true' type='text' maxlength='18' pattern='^(0x|0X)?[0-9A-Fa-f]{16}$' placeholder='e.g., 0x00124b002aa11bb2' value='" + data.ieee + "'>" +
							( useZigbeeDeviceProfile ?
								"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Logical Device" ) + ":</div>" +
								"<div style='margin-bottom: 5px;'>" +
								"<select class='center' data-corners='false' data-wrapper-class='tight ui-btn' id='zigbee-logical-select'>" +
								"<option value=''>" + OSApp.Language._( "Loading logical devices..." ) + "</option>" +
								"</select>" +
								"</div>" +
								"<input type='hidden' id='zigbee-endpoint' value='" + parseInt( data.endpoint, 16 ) + "'>" +
								"<input type='hidden' id='zigbee-use-tuya' value='" + data.useTuya + "'>" +
								"<input type='hidden' id='zigbee-tuya-dp' value='" + ( parseInt( data.tuyaDp, 16 ) || 1 ) + "'>" +
								"<div class='center smaller' style='margin-top:4px;color:#777;'>" + OSApp.Language._( "Mapped attributes are defined in the ZigBee device editor." ) + "</div>" :
								"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Endpoint" ) + ":</div>" +
								"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='zigbee-endpoint' required='true' type='number' min='1' max='255' value='" + parseInt( data.endpoint, 16 ) + "'>" +
								"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Control Mode" ) + ":</div>" +
								"<select class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='zigbee-use-tuya'>" +
								"<option value='0' " + ( data.useTuya === "1" ? "" : "selected='selected'" ) + ">" + OSApp.Language._( "Standard ZCL On/Off" ) + "</option>" +
								"<option value='1' " + ( data.useTuya === "1" ? "selected='selected'" : "" ) + ">" + OSApp.Language._( "Tuya Custom DP" ) + "</option>" +
								"</select>" +
								"<div id='zigbee-tuya-options' style='" + ( data.useTuya === "1" ? "" : "display:none;" ) + "'>" +
								"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Tuya DP ID" ) + ":</div>" +
								"<input class='center' data-corners='false' data-wrapper-class='tight ui-btn stn-name' id='zigbee-tuya-dp' type='number' min='1' max='255' value='" + ( parseInt( data.tuyaDp, 16 ) || 1 ) + "'" + ( data.useTuya === "1" ? "" : " disabled='disabled'" ) + ">" +
								"</div>" )
					).enhanceWithin();

					if ( !useZigbeeDeviceProfile ) {
						select.find( "#zigbee-use-tuya" ).on( "change", function() {
							if ( $( this ).val() === "1" ) {
								select.find( "#zigbee-tuya-options" ).show();
								select.find( "#zigbee-tuya-dp" ).prop( "disabled", false );
							} else {
								select.find( "#zigbee-tuya-options" ).hide();
								select.find( "#zigbee-tuya-dp" ).prop( "disabled", true );
							}
						} );
					}

						var loadZigbeeDevices = function( chosenIeee ) {
							var sel = select.find( "#zigbee-device-select" );
							var refreshZigbeeSelect = function() {
								try { sel.selectmenu( "refresh", true ); } catch( e ) { void e; }
							};
							var getZigbeeFriendlyLabel = function( dev ) {
								var manufacturer = String( dev.manufacturer || "" ).trim();
								var model = String( dev.model || "" ).trim();
								var friendly = String( dev.friendly_name || dev.friendlyName || "" ).trim();
								var cachedLabel = ( dev.ieee && OSApp.ESP32Mode.ZigbeeDeviceDB && OSApp.ESP32Mode.ZigbeeDeviceDB.getCachedLabel && OSApp.ESP32Mode.ZigbeeDeviceDB.getCachedLabel( dev.ieee ) ) || "";
								var localLabel = ( manufacturer && model && OSApp.ESP32Mode.ZigbeeDeviceDB && OSApp.ESP32Mode.ZigbeeDeviceDB.getLocalFriendlyName ) ? ( OSApp.ESP32Mode.ZigbeeDeviceDB.getLocalFriendlyName( manufacturer, model ) || "" ) : "";

								if ( friendly ) { return friendly; }
								if ( cachedLabel ) { return cachedLabel; }
								if ( localLabel ) { return localLabel; }
								if ( model ) { return model; }
								if ( manufacturer ) { return manufacturer; }
								return "Device";
							};
							var updateZigbeeOptionLabel = function( ieee, data ) {
								var label = "";
								var matchedOption;

								if ( !ieee ) {
									return;
								}

								matchedOption = sel.find( "option" ).filter( function() {
									return normalizeZigbeeIeee( $( this ).val() ) === normalizeZigbeeIeee( ieee );
								} );

								if ( !matchedOption.length ) {
									return;
								}

								if ( data && data.vendor && data.model && OSApp.ESP32Mode.ZigbeeDeviceDB && OSApp.ESP32Mode.ZigbeeDeviceDB.buildFriendlyName ) {
									label = OSApp.ESP32Mode.ZigbeeDeviceDB.buildFriendlyName( data.vendor, data.model, data.description );
								} else if ( data ) {
									label = data.vendor || data.description || data.model || "";
								}

								if ( !label ) {
									return;
								}

								if ( String( matchedOption.attr( "data-friendly-name" ) || "" ).trim() ) {
									return;
								}

								matchedOption.text( label + " (" + normalizeZigbeeIeee( ieee ) + ")" );
								refreshZigbeeSelect();
							};
							sel.empty();
							sel.append( "<option value=''>" + OSApp.Language._( "Loading paired devices..." ) + "</option>" );
							refreshZigbeeSelect();

							$.mobile.loading( "show" );

							return OSApp.Firmware.sendToOS( "/zg?pw=", "json" ).done( function( response ) {
								sel.empty();
								sel.append( "<option value=''>" + OSApp.Language._( "-- Select or Enter Custom --" ) + "</option>" );
								if ( response && response.result === 1 && response.devices && response.devices.length > 0 ) {
									loadedDevices = response.devices || [];
									var selectedDeviceIeee = "";
									for ( var i = 0; i < response.devices.length; i++ ) {
										var dev = response.devices[ i ];
										var label = getZigbeeFriendlyLabel( dev );
										var friendlyNameAttr = String( dev.friendly_name || dev.friendlyName || "" ).trim();
										var optionText = label + " (" + dev.ieee + ")";
										var selectedStr = ( normalizeZigbeeIeee( dev.ieee ) === normalizeZigbeeIeee( chosenIeee ) ) ? "selected='selected'" : "";
										if ( selectedStr ) { selectedDeviceIeee = dev.ieee; }
										sel.append( "<option value='" + dev.ieee + "' data-endpoint='" + dev.endpoint + "' data-manufacturer='" + OSApp.Utils.htmlEscape( dev.manufacturer || "" ) + "' data-model='" + OSApp.Utils.htmlEscape( dev.model || "" ) + "' data-friendly-name='" + OSApp.Utils.htmlEscape( friendlyNameAttr ) + "' " + selectedStr + ">" + OSApp.Utils.htmlEscape( optionText ) + "</option>" );

										if ( dev.ieee && dev.manufacturer && dev.model && OSApp.ESP32Mode.ZigbeeDeviceDB ) {
											OSApp.ESP32Mode.ZigbeeDeviceDB.lookup( dev.manufacturer, dev.model ).done( (function( deviceIeee ) {
												return function( dbData ) {
													if ( dbData && ( dbData.vendor || dbData.description || dbData.model ) ) {
														OSApp.ESP32Mode.ZigbeeDeviceDB.setCached( deviceIeee, dbData );
														updateZigbeeOptionLabel( deviceIeee, dbData );
													}
												};
											})( dev.ieee ) );
										}
									}

									if ( selectedDeviceIeee ) {
										sel.val( selectedDeviceIeee );
									}
								} else {
									sel.append( "<option value='' disabled='disabled'>" + OSApp.Language._( "No paired devices found" ) + "</option>" );
								}
								refreshZigbeeSelect();
								if ( useZigbeeDeviceProfile ) {
									updateLogicalDevices( chosenIeee, loadedDevices );
								}
							} ).fail( function() {
								sel.empty();
								sel.append( "<option value='' disabled='disabled'>" + OSApp.Language._( "Error loading devices" ) + "</option>" );
								refreshZigbeeSelect();
							} ).always( function() {
								$.mobile.loading( "hide" );
							} );
						};

						// Initial device list load
						loadZigbeeDevices( data.ieee );

						var autoDetectAndPopulateTuyaSpecs = function( manufacturer, model, select ) {
							if ( manufacturer && model &&
								manufacturer !== OSApp.Language._( "Unknown" ) &&
								model !== OSApp.Language._( "Unknown" ) ) {
								var apiUrl = "https://opensprinklershop.de/zigbee/devices_api.php?manufacturer=" +
									encodeURIComponent( manufacturer ) + "&model=" +
									encodeURIComponent( model ) + "&_=" + Date.now();
								$.ajax( { url: apiUrl, dataType: "json", timeout: 6000 } )
									.done( function( dbData ) {
										if ( dbData && dbData.is_tuya ) {
											// Prefer actuator DPs (valve, switch, lamp, bulb, light, etc.)
											var valveDp = 1;
											if ( dbData.sensors && dbData.sensors.length > 0 ) {
												var firstValidDp = 0;
												var preferredDp = 0;

												for ( var si = 0; si < dbData.sensors.length; si++ ) {
													var sensor = dbData.sensors[ si ] || {};
													var dp = parseInt( sensor.dp, 10 ) || 0;
													if ( dp <= 0 ) {
														continue;
													}

													var nameText = String( sensor.name || "" ).toLowerCase();
													var descText = String( sensor.description || "" ).toLowerCase();
													var text = nameText + " " + descText;

													var isMeta = /battery|temperature_unit|unit|signal|lqi|rssi|voltage/.test( text );
													if ( isMeta ) {
														continue;
													}

													if ( firstValidDp === 0 ) {
														firstValidDp = dp;
													}

													var isActuator = /valve|switch|on[_ -]?off|state|open|close|relay|lamp|bulb|light/.test( text );
													if ( isActuator ) {
														preferredDp = dp;
														break;
													}
												}

												valveDp = preferredDp || firstValidDp || 1;
											}
											select.find( "#zigbee-use-tuya" ).val( "1" ).trigger( "change" );
											select.find( "#zigbee-tuya-dp" ).val( valveDp );
											select.find( "#zigbee-tuya-options" ).show();
										} else {
											select.find( "#zigbee-use-tuya" ).val( "0" ).trigger( "change" );
											select.find( "#zigbee-tuya-options" ).hide();
										}
									} );
							}
						};

						// Populate inputs on device dropdown change
						select.find( "#zigbee-device-select" ).on( "change", function() {
							var chosenIeee = $( this ).val();
							if ( chosenIeee ) {
								select.find( "#zigbee-ieee" ).val( normalizeZigbeeIeee( chosenIeee ) );
								if ( useZigbeeDeviceProfile ) {
									updateLogicalDevices( chosenIeee, loadedDevices );
								} else {
									var chosenEndpoint = $( this ).find( "option:selected" ).data( "endpoint" ) || 1;
									select.find( "#zigbee-endpoint" ).val( chosenEndpoint );

									var manufacturer = $( this ).find( "option:selected" ).data( "manufacturer" );
									var model = $( this ).find( "option:selected" ).data( "model" );
									autoDetectAndPopulateTuyaSpecs( manufacturer, model, select );
								}
							}
						} );

						if ( useZigbeeDeviceProfile ) {
							select.on( "change", "#zigbee-logical-select", function() {
								var selectedOpt = $( this ).find( "option:selected" );
								var ep = selectedOpt.data( "endpoint" ) || 1;
								var useTuya = selectedOpt.data( "usetuya" ) || 0;
								var dp = selectedOpt.data( "tuyadp" ) || 0;
								select.find( "#zigbee-endpoint" ).val( ep );
								select.find( "#zigbee-use-tuya" ).val( useTuya );
								select.find( "#zigbee-tuya-dp" ).val( dp );
							} );
						}

						select.find( "#zigbee-ieee" ).on( "blur", function() {
							$( this ).val( normalizeZigbeeIeee( $( this ).val() ) );
						} );

					}

					refreshStationAttribLayout();
				},
				validateLength = function() {
					var maxSDChars = 240,		// Maximum size of special data when uri encoded. Needs to be less than sizeof(SpecialStationData) i.e. 247 bytes
						sd = select.find( "#http-server" ).val() + "," + select.find( "#http-port" ).val() + "," +
							select.find( "#http-on" ).val() + "," + select.find( "#http-off" ).val(),
						sdLen = encodeURIComponent( sd ).length;

					select.find( "#character-count" ).text( maxSDChars - sdLen );

					if ( sdLen > maxSDChars ) {
						select.find( ".attrib-submit" ).addClass( "ui-disabled" );
						select.find( "#character-tracking" ).addClass( "red-text bold" );
					} else {
						select.find( ".attrib-submit" ).removeClass( "ui-disabled" );
						select.find( "#character-tracking" ).removeClass( "red-text bold" );
					}
				},
				saveChanges = function( checkPassed ) {
					var hs = parseInt( select.find( "#hs" ).val() );
					button.data( "hs", hs );

					if ( hs === 1 ) {
						button.data( "specialData", select.find( "#rf-code" ).val() );
					} else if ( hs === 2 || hs === 6 ) {
						var ip, port, otc, station, hex = "";
						station = ( select.find( "#remote-station" ).val() || 1 ) - 1;
						if ( hs === 2 ) {
							ip = select.find( "#remote-address" ).val().split( "." );
							port = parseInt( select.find( "#remote-port" ).val() ) || 80;
							for ( var i = 0; i < 4; i++ ) {
								hex += OSApp.Utils.pad( parseInt( ip[ i ] ).toString( 16 ) );
							}
							hex += OSApp.Utils.pad( (port>>8).toString( 16 ) ) + OSApp.Utils.pad( (port & 0xff).toString( 16 ) );
							hex += OSApp.Utils.pad( station.toString( 16 ) );
						} else {
							otc = select.find( "#remote-otc" ).val();
							hex += otc;
							hex += ",";
							hex += OSApp.Utils.pad( station.toString( 16 ) );
						}

						if ( checkPassed !== true ) {
							$.mobile.loading( "show" );
							select.find( ".attrib-submit" ).addClass( "ui-disabled" );

							OSApp.Stations.verifyRemoteStation( hex, function( result ) {
								var text;

								if ( result === true ) {
									saveChanges( true );
									return;
								} else if ( result === false || result === -1 ) {
									text = OSApp.Language._( "Unable to reach the remote station." );
								} else if ( result === -2 ) {

									// Likely an invalid password since the firmware version is present but no other data
									text = OSApp.Language._( "Password on remote controller does not match the password on this OSApp.currentSession.controller." );
								} else if ( result === -3 ) {

									// Remote controller is not configured as an extender
									text = OSApp.Language._( "Remote controller is not configured as an extender. Would you like to do this now?" );
								}

								select.one( "popupafterclose", function() {
									$.mobile.loading( "hide" );
									loader.css( "opacity", "" );
								} );

								$.mobile.loading( "show", {
									html: "<h1>" + text + "</h1>" +
										"<button class='ui-btn cancel'>" + OSApp.Language._( "Cancel" ) + "</button>" +
										"<button class='ui-btn continue'>" + OSApp.Language._( "Continue" ) + "</button>",
									textVisible: true,
									theme: "b"
								} );

								var loader = $( ".ui-loader" );

								loader.css( "opacity", ".96" );

								loader.find( ".cancel" ).one( "click", function() {
									$.mobile.loading( "hide" );
									loader.css( "opacity", "" );
								} );

								loader.find( ".continue" ).one( "click", function() {
									$.mobile.loading( "hide" );
									loader.css( "opacity", "" );

									if ( result === -3 ) {
										OSApp.Stations.convertRemoteToExtender( hex );
									}

									saveChanges( true );
								} );

								select.find( ".attrib-submit" ).removeClass( "ui-disabled" );
							} );
							return;
						}

						button.data( "specialData", hex );
					} else if ( hs === 3 ) {
						var sd = OSApp.Utils.pad( select.find( "#gpio-pin" ).val() || "05" );
						sd += select.find( "#active-state" ).val() || "1";
						button.data( "specialData", sd );
					} else if ( hs === 4 || hs === 5 ) {
						var sdata = select.find( "#http-server" ).val();
						sdata += "," + select.find( "#http-port" ).val();
						sdata += "," + select.find( "#http-on" ).val();
						sdata += "," + select.find( "#http-off" ).val();
						button.data( "specialData", sdata );
					} else if ( hs === 7 ) { //RS485 Modbus
						hex = "";
						if (OSApp.Firmware.getHWVersion() === "OSPi") {
							hex = "000000000000"; //ip+port ESP8266 only
							hex += OSApp.Utils.lim( parseInt(select.find( "#modbus-device" ).val()).toString( 16 ) );
						} else {
							ip = select.find( "#modbus-ip" ).val().split( "." );
							port = parseInt( select.find( "#modbus-port" ).val() ) || 502;
							for ( var j = 0; j < 4; j++ ) {
								hex += OSApp.Utils.lim( parseInt( ip[ j ] ).toString( 16 ) );
							}
							hex += OSApp.Utils.lim( port.toString( 16 ), 4 );
							hex += "00"; //device OSPi only
						}
						hex += OSApp.Utils.lim( parseInt(select.find( "#modbus-address" ).val()).toString( 16 ) );
						hex += OSApp.Utils.lim( select.find( "#modbus-regon" ).val(), 4 );
						hex += OSApp.Utils.lim( select.find( "#modbus-dataon" ).val(), 4 );
						hex += OSApp.Utils.lim( select.find( "#modbus-regoff" ).val(), 4 );
						hex += OSApp.Utils.lim( select.find( "#modbus-dataoff" ).val(), 4 );
						button.data( "specialData", hex );
						//000000000000 00 55 0100FF0001000000
					} else if ( hs === 8 ) {
						button.data( "specialData", String( parseInt( select.find( "#gardena-service" ).val(), 10 ) || 0 ) );
					} else if ( hs === 9 ) { // Zigbee Station
						var ieee = normalizeZigbeeIeee( select.find( "#zigbee-ieee" ).val() );
						var endpoint = parseInt( select.find( "#zigbee-endpoint" ).val(), 10 ) || 1;
						var endpointHex = OSApp.Utils.pad( endpoint.toString( 16 ) );
						var useTuya = select.find( "#zigbee-use-tuya" ).val() || "0";
						var tuyaDp = parseInt( select.find( "#zigbee-tuya-dp" ).val(), 10 ) || 1;
						var tuyaDpHex = OSApp.Utils.pad( tuyaDp.toString( 16 ) );

						var reserved = "000000000000000";

						button.data( "specialData", ieee + endpointHex + useTuya + tuyaDpHex + reserved );
					}

					button.data( "um", select.find( "#um" ).is( ":checked" ) ? 1 : 0 );
					button.data( "um2", select.find( "#um2" ).is( ":checked" ) ? 1 : 0 );
					button.data( "ir", select.find( "#ir" ).is( ":checked" ) ? 1 : 0 );
					button.data( "sn1", select.find( "#sn1" ).is( ":checked" ) ? 1 : 0 );
					button.data( "sn2", select.find( "#sn2" ).is( ":checked" ) ? 1 : 0 );
					button.data( "ar", select.find( "#ar" ).is( ":checked" ) ? 1 : 0 );
					button.data( "sd", select.find( "#sd" ).is( ":checked" ) ? 1 : 0 );
					button.data( "us", select.find( "#us" ).is( ":checked" ) ? 1 : 0 );
					name.html( select.find( "#stn-name" ).val() );
					if (OSApp.Supported.fas())
						button.attr( "data-fas", select.find( "#fas").val());

					var seqGroupName = select.find( "span.seqgrp" ).text();
					button.attr( "data-gid", OSApp.Groups.mapGIDNameToValue( seqGroupName ) );

					// Update the notes section
					sites[ currentSite ].notes[ sid ] = select.find( "#stn-notes" ).val();
					OSApp.Storage.set( { "sites": JSON.stringify( sites ) }, () => OSApp.Network.cloudSaveSites() );

					submitStations( sid );
					select.popup( "destroy" ).remove();
				},
				select = "<div data-overlay-theme='b' data-role='popup' data-theme='a' id='stn_attrib'>" +
					"<fieldset style='margin:0' data-mini='true' data-corners='false' data-role='controlgroup'><form><div id='station-tabs'>";

			if ( typeof sid !== "number" ) {
				return false;
			}

			// Setup two tabs for station configuration (Basic / Advanced) when applicable
			if ( OSApp.Supported.special() ) {
				select += "<ul class='tabs'>" +
					"<li class='current' data-tab='tab-basic'>" + OSApp.Language._( "Basic" ) + "</li>" +
					"<li data-tab='tab-advanced'>" + OSApp.Language._( "Advanced" ) + "</li>" +
					"</ul>";
			}

			// Start of Basic Tab settings
			select += "<div id='tab-basic' class='tab-content current'>";

			select += "<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Station Name" ) + ":</div>" +
				"<input class='bold center' data-corners='false' data-wrapper-class='tight stn-name ui-btn' id='stn-name' type='text' value=\"" +
				OSApp.currentSession.controller.stations.snames[sid] + "\">";

			select += "<button class='changeBackground'>" +
				( typeof sites[ currentSite ].images[ sid ] !== "string" ? OSApp.Language._( "Add" ) : OSApp.Language._( "Change" ) ) + " " + OSApp.Language._( "Image" ) +
				"</button>";

			if ( !OSApp.Stations.isMaster( sid ) ) {
				if ( OSApp.Supported.master( OSApp.Constants.options.MASTER_STATION_1 ) ) {
					select += "<label for='um'><input class='needsclick' data-iconpos='right' id='um' type='checkbox' " +
						( ( button.data( "um" ) === 1 ) ? "checked='checked'" : "" ) + ">" + OSApp.Language._( "Use Master" ) + " " +
						( OSApp.Supported.master( OSApp.Constants.options.MASTER_STATION_2 ) ? "1" : "" ) + "</label>";
				}

				if ( OSApp.Supported.master( OSApp.Constants.options.MASTER_STATION_2 ) ) {
					select += "<label for='um2'><input class='needsclick' data-iconpos='right' id='um2' type='checkbox' " +
						( ( button.data( "um2" ) === 1 ) ? "checked='checked'" : "" ) + ">" + OSApp.Language._( "Use Master" ) + " 2" +
						"</label>";
				}

				if ( OSApp.Supported.ignoreRain() ) {
					select += "<label for='ir'><input class='needsclick' data-iconpos='right' id='ir' type='checkbox' " +
						( ( button.data( "ir" ) === 1 ) ? "checked='checked'" : "" ) + ">" + OSApp.Language._( "Ignore Rain" ) +
						"</label>";
				}

				if ( OSApp.Supported.ignoreSensor( OSApp.Constants.options.IGNORE_SENSOR_1 ) ) {
					select += "<label for='sn1'><input class='needsclick' data-iconpos='right' id='sn1' type='checkbox' " +
						( ( button.data( "sn1" ) === 1 ) ? "checked='checked'" : "" ) + ">" + OSApp.Language._( "Ignore Sensor 1" ) +
						"</label>";
				}

				if ( OSApp.Supported.ignoreSensor( OSApp.Constants.options.IGNORE_SENSOR_2 ) ) {
					select += "<label for='sn2'><input class='needsclick' data-iconpos='right' id='sn2' type='checkbox' " +
						( ( button.data( "sn2" ) === 1 ) ? "checked='checked'" : "" ) + ">" + OSApp.Language._( "Ignore Sensor 2" ) +
						"</label>";
				}

				if ( OSApp.Supported.actRelay() ) {
					select += "<label for='ar'><input class='needsclick' data-iconpos='right' id='ar' type='checkbox' " +
						( ( button.data( "ar" ) === 1 ) ? "checked='checked'" : "" ) + ">" + OSApp.Language._( "Activate Relay" ) +
						"</label>";
				}

				if ( OSApp.Supported.disabled() ) {
					select += "<label for='sd'><input class='needsclick' data-iconpos='right' id='sd' type='checkbox' " +
						( ( button.data( "sd" ) === 1 ) ? "checked='checked'" : "" ) + ">" + OSApp.Language._( "Disable" ) +
						"</label>";
				}

				if ( OSApp.Supported.sequential() && !OSApp.Supported.groups() ) {
					select += "<label for='us'><input class='needsclick' data-iconpos='right' id='us' type='checkbox' " +
						( ( button.data( "us" ) === 1 ) ? "checked='checked'" : "" ) + ">" + OSApp.Language._( "Sequential" ) +
						"</label>";
				}
			}

			select += "<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Station Notes" ) + ":</div>" +
				"<textarea data-corners='false' class='tight stn-notes' id='stn-notes'>" +
				( sites[ currentSite ].notes[ sid ] ? sites[ currentSite ].notes[ sid ] : "" ) +
				"</textarea>";

			select += "</div>";

			// Start of Advanced Tab settings.
			select += "<div id='tab-advanced' class='tab-content'>";

			// Create sequential group selection menu
			if ( OSApp.Supported.groups() && !OSApp.Stations.isMaster( sid ) ) {
				var groupSchedulingLabel = "<div class='ui-bar-a ui-bar seq-container'>" + OSApp.Language._( "Sequential Group" ) + ":";

				// Add info button showing current scheduling mode
				if ( typeof OSApp.currentSession.controller.options.ginv !== "undefined" ) {
					var invertHelpText = OSApp.currentSession.controller.options.ginv === 1 ?
						OSApp.Language._( "Inverted mode: Same group parallel, different groups sequential, P always sequential" ) :
						OSApp.Language._( "Default mode: Each group sequential, different groups parallel" );
					groupSchedulingLabel += "<button data-helptext='" + invertHelpText + "' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>";
				}
				groupSchedulingLabel += "</div>";

				select +=
					groupSchedulingLabel +
					"<select id='gid' class='seqgrp' data-mini='true'></select>" +
					"<div><p id='prohibit-change' class='center hidden' style='color: #ff0033;'>" + OSApp.Language._( "Changing group designation is prohibited while station is running" ) + "</p></div>";

				//Flow alert setpoint
				if (OSApp.Supported.fas()) { // fas = flow alert setpoint
					var fas = OSApp.currentSession.controller.stations.stn_fas[ sid ].toFixed(2) / 100;
					select += "<div class='ui-bar-a ui-bar'>" + OSApp.Language._("Flow alert setpoint") + " (liter/min):</div>" +
						"<input class='center' id='fas' type='text' inputmode='decimal' min='0' max='640' value='" + OSApp.Utils.formatNumber( fas, { useGrouping: false } ) + "' >";
						if (OSApp.currentSession.controller.stations.stn_favg) {
							select += "<div class='ui-bar-a ui-bar'>" + OSApp.Language._("Average flow value") + " (liter/min):</div>" +
							"<label class='center'>" + OSApp.Utils.formatNumber( OSApp.currentSession.controller.stations.stn_favg[ sid ].toFixed(2) / 100, { useGrouping: false } ) + "</label>";
						}
				}
				}

			// Station tab is initially set to disabled until we have refreshed station data from firmware
			// Note: HTTPS and Remote OTC stations are supported at the same time with Email notification support
			if ( OSApp.Supported.special() ) {
				select +=
					"<div class='ui-bar-a ui-bar'>" + OSApp.Language._( "Station Type" ) + ":</div>" +
					"<select data-mini='true' id='hs'>" +
					"<option data-hs='0' value='0'" + ( OSApp.Stations.isSpecial( sid ) ? "" : "selected" ) + ">" + OSApp.Language._( "Standard" ) + "</option>" +
					"<option data-hs='1' value='1'>" + OSApp.Language._( "RF" ) + "</option>" +
					"<option data-hs='2' value='2'>" + OSApp.Language._( "Remote Station (IP)" ) + "</option>" +
					"<option data-hs='3' value='3'" + (
						(
							( typeof OSApp.currentSession.controller.settings.gpio !== "undefined" && OSApp.currentSession.controller.settings.gpio.length > 0 ) || OSApp.Firmware.getHWVersion() === "OSPi" || OSApp.Firmware.getHWVersion() === "2.3"
						) ? ">" : " disabled>"
					) + OSApp.Language._( "GPIO" ) + "</option>" +
					"<option data-hs='4' value='4'>" + OSApp.Language._( "HTTP" ) + "</option>" +
					"<option data-hs='5' value='5'" + ( typeof OSApp.currentSession.controller.settings.email === "object" ? ">" : " disabled>" ) + OSApp.Language._( "HTTPS" ) + "</option>" +
					"<option data-hs='6' value='6'" + ( typeof OSApp.currentSession.controller.settings.email === "object" ? ">" : " disabled>" ) + OSApp.Language._( "Remote Station (OTC)" ) + "</option>" +
					"<option data-hs='7' value='7'>" + OSApp.Language._( "RS 485 Modbus" ) + "</option>" +
					"<option data-hs='8' value='8'" + ( OSApp.Firmware.isGardenaAvailable() ? ">" : " disabled>" ) + OSApp.Language._( "Gardena" ) + "</option>" +
					"<option data-hs='9' value='9'" + ( OSApp.Firmware.isZigbeeAvailable() ? ">" : " disabled>" ) + OSApp.Language._( "Zigbee" ) + "</option>" +
					"</select>" +
					"<div id='specialOpts'></div>";
			}

			select += "</div>";

			// Common Submit button
			select += "<input data-wrapper-class='attrib-submit' data-theme='b' type='submit' value='" + OSApp.Language._( "Submit" ) + "' /></form></fieldset></div>";

			select = $( select ).enhanceWithin().on( "submit", "form", function() {
				saveChanges( sid );
				return false;
			} );

			// Populate sequential group selection menu
			if ( OSApp.Supported.groups() ) {
				var seqGroupSelect = select.find( "select.seqgrp" ),
					seqGroupLabel = select.find( "span.seqgrp" ),
					stationGID = OSApp.Stations.getGIDValue( sid );

				var isRunning = OSApp.Stations.isRunning( sid ),
					prohibitChange = select.find( "p#prohibit-change" );
				if ( isRunning ) {
					seqGroupSelect.addClass( "ui-state-disabled" );
					prohibitChange.removeClass( "hidden" );
				} else {
					seqGroupSelect.removeClass( "ui-state-disabled" );
					prohibitChange.addClass( "hidden" );
				}

				for ( var i = 0; i <= OSApp.Constants.options.NUM_SEQ_GROUPS; i++ ) {
					var value = OSApp.Groups.mapIndexToGIDValue( i ),
						label = OSApp.Groups.mapGIDValueToName( value ),
						option = $(
							"<option data-gid='" + value + "' value='" +
							value + "'>" +  OSApp.Language._( label ) + "</option>"
						);

					if ( value === stationGID ) {
						option.prop( "selected", true );
						seqGroupLabel.text( label );
					} else {
						option.prop( "selected", false  );
					}
					seqGroupSelect.append( option );
				}
			}

			// Display the selected tab when clicked
			select.find( "ul.tabs li" ).click( function() {
				var tabId = $( this ).attr( "data-tab" );

				$( "ul.tabs li" ).removeClass( "current" );
				$( ".tab-content" ).removeClass( "current" );

				$( this ).addClass( "current" );
				$( "#" + tabId ).addClass( "current" );
			} );

			// Update Advanced tab whenever a new special station type is selected
			select.find( "#hs" ).on( "change", function() {
				var value = parseInt( $( this ).val() );
				showSpecialOptions( value );
				return false;
			} );

			// Refresh station data from firmware and update the Advanced tab to reflect special station type
			var stationTypeSelect = select.find( "#hs" );
			var setStationTypeEditable = function( editable ) {
				stationTypeSelect.prop( "disabled", !editable );
				try {
					stationTypeSelect.selectmenu( editable ? "enable" : "disable" );
				} catch ( e ) {
					void e;
					// Fallback for non-enhanced cases
					stationTypeSelect.toggleClass( "ui-disabled", !editable );
				}
			};

			if ( OSApp.Stations.isSpecial( sid ) ) {
				setStationTypeEditable( false );
				OSApp.Sites.updateControllerStationSpecial( function() {
					var specialEntry = OSApp.currentSession.controller.special && OSApp.currentSession.controller.special[ sid ];
					var specialType = specialEntry && typeof specialEntry.st !== "undefined" ? specialEntry.st : 0;
					var opt = stationTypeSelect.find( "option[data-hs='" + specialType + "']" );
					if ( !opt.length ) {
						opt = stationTypeSelect.find( "option[data-hs='0']" );
					}
					opt.prop( "selected", true );
					try { stationTypeSelect.selectmenu( "refresh", true ); } catch ( e ) { void e; }
					setStationTypeEditable( true );
					stationTypeSelect.change();
				} );
			} else {
				setStationTypeEditable( true );
				stationTypeSelect.find( "option[data-hs='0']" ).prop( "selected", true );
				try { stationTypeSelect.selectmenu( "refresh", true ); } catch ( e ) { void e; }
				stationTypeSelect.change();
			}

			select.find( ".changeBackground" ).on( "click", function( e ) {
				e.preventDefault();
				var button = this;

				OSApp.UIDom.getPicture( function( image ) {
					sites[ currentSite ].images[ sid ] = image;
					OSApp.Storage.set( { "sites":JSON.stringify( sites ) }, () => OSApp.Network.cloudSaveSites() );
					updateContent();

					button.innerHTML =  OSApp.Language._( "Change" ) + " " + OSApp.Language._( "Image" );
				} );
			} );

			$.mobile.pageContainer.append( select );

			var opts = { history: false };

			if ( OSApp.currentDevice.isiOS ) {
				var pageTop = OSApp.UIDom.getPageTop();

				opts.x = pageTop.x;
				opts.y = pageTop.y;
			} else {
				opts.positionTo = "window";
			}

			select.popup( opts ).popup( "open" );
			refreshStationAttribLayout();
		},
		submitStations = function( id ) {
			var master = {},
				master2 = {},
				sequential = {},
				special = {},
				rain = {},
				sensor1 = {},
				sensor2 = {},
				relay = {},
				disable = {},
				names = {},
				attrib, bid, sid, gid, s, fas;

			for ( bid = 0; bid < OSApp.currentSession.controller.settings.nbrd; bid++ ) {
				if ( OSApp.Supported.master( OSApp.Constants.options.MASTER_STATION_1 ) ) {
					master[ "m" + bid ] = 0;
				}
				if ( OSApp.Supported.master( OSApp.Constants.options.MASTER_STATION_2 ) ) {
					master2[ "n" + bid ] = 0;
				}
				if ( OSApp.Supported.sequential() ) {
					sequential[ "q" + bid ] = 0;
				}
				if ( OSApp.Supported.special() ) {
					special[ "p" + bid ] = 0;
				}
				if ( OSApp.Supported.ignoreRain() ) {
					rain[ "i" + bid ] = 0;
				}
				if ( OSApp.Supported.ignoreSensor( OSApp.Constants.options.IGNORE_SENSOR_1 ) ) {
					sensor1[ "j" + bid ] = 0;
				}
				if ( OSApp.Supported.ignoreSensor( OSApp.Constants.options.IGNORE_SENSOR_2 ) ) {
					sensor2[ "k" + bid ] = 0;
				}
				if ( OSApp.Supported.actRelay() ) {
					relay[ "a" + bid ] = 0;
				}
				if ( OSApp.Supported.disabled() ) {
					disable[ "d" + bid ] = 0;
				}

				for ( s = 0; s < 8; s++ ) {
					sid = bid * 8 + s;
					attrib = page.find( "#attrib-" + sid );

					if ( OSApp.Supported.master( OSApp.Constants.options.MASTER_STATION_1 ) ) {
						master[ "m" + bid ] = ( master[ "m" + bid ] ) + ( attrib.data( "um" ) << s );
					}

					if ( OSApp.Supported.master( OSApp.Constants.options.MASTER_STATION_2 ) ) {
						master2[ "n" + bid ] = ( master2[ "n" + bid ] ) + ( attrib.data( "um2" ) << s );
					}

					if ( OSApp.Supported.sequential() ) {
						sequential[ "q" + bid ] = ( sequential[ "q" + bid ] ) + ( attrib.data( "us" ) << s );
					}

					if ( OSApp.Supported.special() ) {
						special[ "p" + bid ] = ( special[ "p" + bid ] ) + ( ( attrib.data( "hs" ) ? 1 : 0 ) << s );
					}

					if ( OSApp.Supported.ignoreRain() ) {
						rain[ "i" + bid ] = ( rain[ "i" + bid ] ) + ( attrib.data( "ir" ) << s );
					}

					if ( OSApp.Supported.ignoreSensor( OSApp.Constants.options.IGNORE_SENSOR_1 ) ) {
						sensor1[ "j" + bid ] = ( sensor1[ "j" + bid ] ) + ( attrib.data( "sn1" ) << s );
					}

					if ( OSApp.Supported.ignoreSensor( OSApp.Constants.options.IGNORE_SENSOR_2 ) ) {
						sensor2[ "k" + bid ] = ( sensor2[ "k" + bid ] ) + ( attrib.data( "sn2" ) << s );
					}

					if ( OSApp.Supported.actRelay() ) {
						relay[ "a" + bid ] = ( relay[ "a" + bid ] ) + ( attrib.data( "ar" ) << s );
					}

					if ( OSApp.Supported.disabled() ) {
						disable[ "d" + bid ] = ( disable[ "d" + bid ] ) + ( attrib.data( "sd" ) << s );
					}

					// Only send the name of the station being updated
					if ( sid === id ) {

						// Send the name as entered; the firmware URL-decodes and stores spaces correctly.
						names[ "s" + sid ] = page.find( "#station_" + sid ).text();

						if ( OSApp.Supported.special() && attrib.data( "hs" ) ) {
							special.st = attrib.data( "hs" );
							special.sd = attrib.data( "specialData" );
							special.sid = id;
						}

						if ( OSApp.Supported.groups() ) {
							gid = attrib.attr( "data-gid" );
						}

						if (OSApp.Supported.fas()) {
							fas = Math.floor(OSApp.Utils.parseNumber( attrib.attr( "data-fas" ) ) * 100);
						}
					}
				}
			}

			$.mobile.loading( "show" );
			OSApp.Firmware.sendToOS( "/cs?pw=&" + $.param( names ) +
				( OSApp.Supported.master( OSApp.Constants.options.MASTER_STATION_1 ) ? "&" + $.param( master ) : "" ) +
				( OSApp.Supported.master( OSApp.Constants.options.MASTER_STATION_2 ) ? "&" + $.param( master2 ) : "" ) +
				( OSApp.Supported.sequential() ? "&" + $.param( sequential ) : "" ) +
				( OSApp.Supported.special() ? "&" + $.param( special ) : "" ) +
				( OSApp.Supported.ignoreRain() ? "&" + $.param( rain ) : "" ) +
				( OSApp.Supported.ignoreSensor( OSApp.Constants.options.IGNORE_SENSOR_1 ) ? "&" + $.param( sensor1 ) : "" ) +
				( OSApp.Supported.ignoreSensor( OSApp.Constants.options.IGNORE_SENSOR_2 ) ? "&" + $.param( sensor2 ) : "" ) +
				( OSApp.Supported.actRelay() ? "&" + $.param( relay ) : "" ) +
				( OSApp.Supported.disabled() ? "&" + $.param( disable ) : "" ) +
				( OSApp.Supported.groups() ? "&g" + id + "=" + gid : "" ) +
				( OSApp.Supported.fas() ? "&f" + id + "=" + fas : "")
			).done( function() {
				OSApp.Errors.showError( OSApp.Language._( "Stations have been updated" ) );
				OSApp.Sites.updateController( function() {
					$( "html" ).trigger( "datarefresh" );
				} );
			} );
		},
		updateClock = function() {

			// Update the current time
			OSApp.uiState.timers.clock = {
				val: OSApp.currentSession.controller.settings.devt,
				update: function() {
					page.find( "#clock-s" ).text( OSApp.Dates.dateToString( new Date( this.val * 1000 ), null, 1 ) );
				}
			};
		},
		compareCardsGroupView = function( a, b ) {

			/* Sorting order: 	master ->
								sequential group id ->
								active status ->
								station id OR alphabetical
			*/

			var cardA = $( a ), cardB = $( b );

			// Station IDs
			var sidA = OSApp.Cards.getSID( cardA );
			var sidB = OSApp.Cards.getSID( cardB );

			// Station Names
			var nameA = OSApp.Stations.getName( sidA );
			var nameB = OSApp.Stations.getName( sidB );

			// Verify if a master station
			var masA = OSApp.Stations.isMaster( sidA ) > 0 ? 1 : 0;
			var masB = OSApp.Stations.isMaster( sidB ) > 0 ? 1 : 0;

			if ( masA > masB ) {
				return -1;
			} else if ( masA < masB ) {
				return 1;
			} else { // If both or neither master check group id

				var gidA = OSApp.Stations.getGIDValue( OSApp.Cards.getSID( cardA ) );
				var gidB = OSApp.Stations.getGIDValue( OSApp.Cards.getSID( cardB ) );

				if ( gidA < gidB ) {
					return -1;
				} else if ( gidA > gidB ) {
					return 1;
				} else { // If same group shift running stations up

					var statusA = OSApp.Stations.getStatus( sidA );
					var statusB = OSApp.Stations.getStatus( sidB );

					if ( statusA > statusB ) {
						return -1;
					} else if ( statusA < statusB ) {
						return 1;
					} else {
						if( OSApp.uiState.sortByStationName ) {
							if ( nameA < nameB ) { return -1; } else if ( nameA > nameB ) { return 1; } else { return 0; }
						}else{
							if ( sidA < sidB ) { return -1; } else if ( sidA > sidB ) { return 1; } else { return 0; }
						}
					}
				}
			}
		},
		compareCardsStandardView = function( a, b ) {

			/* Sorting order: 	running status ->
								station id OR alphabetical
			 */

			var cardA = $( a ), cardB = $( b );

			var sidA = OSApp.Cards.getSID( cardA );
			var sidB = OSApp.Cards.getSID( cardB );

			var nameA = OSApp.Stations.getName( sidA );
			var nameB = OSApp.Stations.getName( sidB );

			var statusA = OSApp.Stations.getStatus( sidA );
			var statusB = OSApp.Stations.getStatus( sidB );

			if ( statusA > statusB ) {
				return -1;
			} else if ( statusA < statusB ) {
				return 1;
			} else {
				if ( OSApp.uiState.sortByStationName){
					if ( nameA < nameB ) {
						return -1;
					} else if ( nameA > nameB ) {
						return 1;
					} else {
						return 0;
					}
				} else {
					if ( sidA < sidB ) {
						return -1;
					}
					if ( sidA > sidB ) {
						return 1;
					}
					return 0;
				}
			}
		},

		updateGroupView = function( cardHolder, cardList ) {
			var thisCard, nextCard, divider, label, idx;

			for ( idx = 0; idx < cardHolder.children().length; idx++ ) {
				thisCard = OSApp.CardList.getCardByIndex( cardList, idx );
				OSApp.Cards.setGroupLabel( thisCard, OSApp.Cards.getGIDName( thisCard ) );
			}
			for ( idx = 0; idx < cardHolder.children().length - 1; idx++ ) {
				thisCard = OSApp.CardList.getCardByIndex( cardList, idx );
				nextCard = OSApp.CardList.getCardByIndex( cardList, idx + 1 );

				divider = OSApp.Cards.getDivider( thisCard );
				label = OSApp.Cards.getGroupLabel( thisCard );

				// Display master separately
				if ( OSApp.Cards.isMasterStation( thisCard ) ) {
					if ( !OSApp.Cards.isMasterStation( nextCard ) ) {
						divider.show();
					} else {
						divider.hide();
					}
					label.addClass( "hidden" );
					continue;
				}

				if ( OSApp.Stations.getGIDValue( OSApp.Cards.getSID( thisCard ) ) !== OSApp.Stations.getGIDValue( OSApp.Cards.getSID( nextCard ) ) ) {
					divider.show();
				} else {
					divider.hide();
				}
			}
			OSApp.Cards.getDivider( nextCard ).show(); // Last group divider
			OSApp.Cards.setGroupLabel( nextCard, OSApp.Cards.getGIDName( nextCard ) );
		},
		updateStandardView = function( cardHolder, cardList ) {
			var thisCard, nextCard, divider, label, idx;
			for ( idx = 0; idx < cardHolder.children().length - 1; idx++ ) {
				thisCard = OSApp.CardList.getCardByIndex( cardList, idx );
				nextCard = OSApp.CardList.getCardByIndex( cardList, idx + 1 );

				divider = OSApp.Cards.getDivider( thisCard );
				divider.hide(); // Remove all dividers when switching from group view

				OSApp.Cards.setGroupLabel( thisCard, OSApp.Groups.mapGIDValueToName( OSApp.Stations.getGIDValue( OSApp.Cards.getSID( thisCard ) ) ) );
				label = OSApp.Cards.getGroupLabel( thisCard );
				if ( typeof label !== "undefined" && OSApp.Cards.isMasterStation( thisCard ) ) {
					label.addClass( "hidden" );
				}

				//  Display divider between active and non-active stations
				if ( OSApp.Stations.isRunning( OSApp.Cards.getSID( thisCard ) ) &&
					!OSApp.Stations.isRunning( OSApp.Cards.getSID( nextCard ) ) ) {
					divider.show();
				}
			}
			if (nextCard) {
				OSApp.Cards.getDivider( nextCard ).hide();
				OSApp.Cards.setGroupLabel( nextCard, OSApp.Groups.mapGIDValueToName( OSApp.Stations.getGIDValue( idx ) ) );
				label = OSApp.Cards.getGroupLabel( nextCard );
				if ( typeof label !== "undefined" && OSApp.Cards.isMasterStation( nextCard ) ) {
					label.addClass( "hidden" );
				}
			}
		},
		reorderCards = function() {
			var cardHolder = page.find( "#os-stations-list" ),
				cardList = cardHolder.children(),
				compareCards = OSApp.uiState.groupView ? compareCardsGroupView : compareCardsStandardView;

			// Sort stations
			cardList.sort( compareCards ).detach().appendTo( cardHolder );

			if ( OSApp.Supported.groups() && OSApp.uiState.groupView ) {
				updateGroupView( cardHolder, cardList );
			} else {
				updateStandardView( cardHolder, cardList );
			}
		},
		getDashboardTitle = function() {
			if ( OSApp.currentSession.local ) {
				return OSApp.currentSession.controller.settings?.dname || "";
			}

			return OSApp.currentSession.currentSite || currentSite || siteSelect.val() || "";
		},
		updateContent = function() {
			var cardHolder = page.find( "#os-stations-list" ),
				cardList = cardHolder.children(),
				isScheduled, isRunning, pname, rem, qPause, card, line, hasImage;

			if ( !page.hasClass( "ui-page-active" ) ) {
				return;
			}

			updateClock();
			updateSites();
			OSApp.Dashboard.updateWaterLevel();
			OSApp.Analog.updateSensorShowArea( page );

			// updateSites() populates sites[ currentSite ] inside an async Storage.get callback,
			// so on the synchronous path here (and on the very first datarefresh) the entry may
			// not exist yet. Ensure a valid structure exists before any .images/.notes/.lastRunTime
			// access below and in addCard(), otherwise rendering throws
			// "can't access property images, sites[currentSite] is undefined".
			if ( !sites || typeof sites !== "object" ) {
				sites = {};
			}
			if ( !currentSite ) {
				currentSite = "default";
			}
			if ( !sites[ currentSite ] || typeof sites[ currentSite ] !== "object" ) {
				sites[ currentSite ] = {
					images: {},
					notes: {},
					lastRunTime: {}
				};
			}
			if ( typeof sites[ currentSite ].images !== "object" ) {
				sites[ currentSite ].images = {};
			}
			if ( typeof sites[ currentSite ].notes !== "object" ) {
				sites[ currentSite ].notes = {};
			}
			if ( typeof sites[ currentSite ].lastRunTime !== "object" ) {
				sites[ currentSite ].lastRunTime = {};
			}

			page.find( ".sitename" ).text( getDashboardTitle() );
			page.find( ".sitename" ).toggleClass( "hidden", OSApp.currentSession.local ? ( OSApp.currentSession.controller.settings?.dname ? false : true ) : false );

			// New view: Show program instead of zones
			var displayOption = OSApp.ProgramView.Constants.SHOW_ZONES;
			if (Object.hasOwn(localStorage, 'displayOption'))
				displayOption = localStorage.displayOption;
			OSApp.ProgramView.updateProgramShowArea( page, displayOption & OSApp.ProgramView.Constants.SHOW_PROGRAMS );

			// Remove unused stations
			OSApp.CardList.getAllCards( cardList ).filter( function( _, a ) {
				return parseInt( $( a ).data( "station" ), 10 ) >= OSApp.currentSession.controller.stations.snames.length
					|| !(displayOption & OSApp.ProgramView.Constants.SHOW_ZONES);
			} ).remove();

			if (!(displayOption & OSApp.ProgramView.Constants.SHOW_ZONES))
				return;

			for ( var sid = 0; sid < OSApp.currentSession.controller.stations.snames.length; sid++ ) {
				isScheduled = OSApp.Stations.getPID( sid ) > 0;
				isRunning = OSApp.Stations.getStatus( sid ) > 0;
				pname = isScheduled ? OSApp.Programs.pidToName( OSApp.Stations.getPID( sid ) ) : "";
				rem = OSApp.Stations.getRemainingRuntime( sid ),
					qPause = OSApp.StationQueue.isPaused(),
					hasImage = sites[ currentSite ].images[ sid ] ? true : false;

				card = OSApp.CardList.getCardBySID( cardList, sid );

				if ( card.length === 0 ) {
					cards = "";
					addCard( sid );
					cardHolder.append( cards );
				} else {
					card.find( ".ui-body > img" ).attr( "src", ( hasImage ? "data:image/jpeg;base64," + sites[ currentSite ].images[ sid ] : OSApp.UIDom.getAppURLPath() + "img/placeholder.png" ) );

					if ( OSApp.Stations.isDisabled( sid ) ) {
						if ( !page.hasClass( "show-hidden" ) ) {
							card.hide();
						}
						card.addClass( "station-hidden" );
					} else {
						card.show().removeClass( "station-hidden" );
					}

					card.find( "#station_" + sid ).text( OSApp.Stations.getName( sid) );

					var specIconClass = "ui-icon-wifi";
					if ( OSApp.Stations.isSpecial( sid ) ) {
						var stObj = OSApp.currentSession.controller.special && OSApp.currentSession.controller.special[ sid ];
						var specialType = stObj ? parseInt( stObj.st, 10 ) : 0;
						if ( specialType === 7 ) {
							specIconClass = "ui-icon-rs485";
						} else if ( specialType === 8 ) {
							specIconClass = "ui-icon-gardena";
						} else if ( specialType === 9 ) {
							specIconClass = "ui-icon-zigbee";
						}
					}
					var zigbeeClass = getZigbeeIconStateClass( sid );
					card.find( ".special-station" )
						.removeClass( "hidden ui-icon-wifi ui-icon-rs485 ui-icon-gardena ui-icon-zigbee zigbee-on zigbee-off zigbee-wait zigbee-error" )
						.addClass( specIconClass + ( OSApp.Stations.isSpecial( sid ) ? ( specIconClass === "ui-icon-zigbee" ? ( " " + zigbeeClass ) : "" ) : " hidden" ) );

					var zigbeeBatteryPercent = getZigbeeStationBatteryPercent( sid );
					var batteryBadge = card.find( ".zigbee-station-battery" );
					if ( !batteryBadge.length ) {
						batteryBadge = $( "<span class='zigbee-station-battery card-icon hidden'></span>" );
						card.find( ".ui-body" ).append( batteryBadge );
					}

					if ( zigbeeBatteryPercent === null ) {
						batteryBadge.empty().addClass( "hidden" );
					} else {
						batteryBadge.html( OSApp.Analog.renderBatteryIcon( zigbeeBatteryPercent, false ) ).removeClass( "hidden" );
					}

					var displayRunning = isRunning;
					card.find( ".station-status" ).removeClass( "on off wait" ).addClass( displayRunning ? "on" : ( isScheduled ? "wait" : "off" ) );
					if ( OSApp.Stations.isMaster( sid ) ) {
						card.find( ".station-settings" ).removeClass( "ui-icon-gear" ).addClass( "ui-icon-master" );
					} else {
						card.find( ".station-settings" ).removeClass( "ui-icon-master" ).addClass( "ui-icon-gear" );
					}

					card.find( ".station-settings" ).data( {
						um: OSApp.Supported.master( OSApp.Constants.options.MASTER_STATION_1 ) ? OSApp.StationAttributes.getMasterOperation( sid, OSApp.Constants.options.MASTER_STATION_1 ) : undefined,
						um2: OSApp.Supported.master( OSApp.Constants.options.MASTER_STATION_2 ) ? OSApp.StationAttributes.getMasterOperation( sid, OSApp.Constants.options.MASTER_STATION_2 ) : undefined,
						ir: OSApp.Supported.ignoreRain() ? OSApp.StationAttributes.getIgnoreRain( sid ) : undefined,
						sn1: OSApp.Supported.ignoreSensor( OSApp.Constants.options.IGNORE_SENSOR_1 ) ? OSApp.StationAttributes.getIgnoreSensor( sid, OSApp.Constants.options.IGNORE_SENSOR_1 ) : undefined,
						sn2: OSApp.Supported.ignoreSensor( OSApp.Constants.options.IGNORE_SENSOR_2 ) ? OSApp.StationAttributes.getIgnoreSensor( sid, OSApp.Constants.options.IGNORE_SENSOR_2 ) : undefined,
						ar: OSApp.Supported.actRelay() ? OSApp.StationAttributes.getActRelay( sid ) : undefined,
						sd: OSApp.Supported.disabled() ? OSApp.StationAttributes.getDisabled( sid ) : undefined,
						us: OSApp.Supported.sequential() ? OSApp.StationAttributes.getSequential( sid ) : undefined,
						hs: OSApp.Supported.special() ? OSApp.StationAttributes.getSpecial( sid ) : undefined,
						gid: OSApp.Supported.groups() ? OSApp.Stations.getGIDValue( sid ) : undefined
					} );

					if ( !OSApp.Stations.isMaster( sid ) && ( isScheduled || isRunning ) ) {
						line = ( isRunning ? OSApp.Language._( "Running" ) + " " + pname : OSApp.Language._( "Scheduled" ) + " " +
							( OSApp.Stations.getStartTime( sid ) ? OSApp.Language._( "for" ) + " " + OSApp.Dates.dateToString( new Date( OSApp.Stations.getStartTime( sid ) * 1000 ) ) : pname ) );
						if ( rem > 0 ) {

							// Show the remaining time if it's greater than 0
							line += " <span id=" + ( qPause ? "'pause" : "'countdown-" ) + sid + "' class='nobr'>(" + OSApp.Dates.sec2hms( rem ) + " " + OSApp.Language._( "remaining" ) + ")</span>";

							if ( isRunning ) {
								addTimer( sid, rem );
							} else {
								// Station is scheduled/paused but not running - remove timer if it exists
								if ( OSApp.uiState.timers[ "station-" + sid ] ) {
									delete OSApp.uiState.timers[ "station-" + sid ];
								}
							}
						}
						if ( card.find( ".rem" ).length === 0 ) {
							card.find( ".ui-body" ).append( "<p class='rem center'>" + line + "</p>" );
						} else {
							card.find( ".rem" ).html( line );
						}
					} else {
						card.find( ".rem" ).remove();
					}

				}
			}

			reorderCards();
		},
		updateSites = function( callback ) {
			callback = callback || function() {};

			currentSite = OSApp.currentSession.currentSite || siteSelect.val() || currentSite || "default";
			OSApp.Storage.get( "sites", function( data ) {
				sites = OSApp.Sites.parseSites( data.sites ) || {};
				if ( typeof sites !== "object" ) {
					sites = {};
				}

				if ( !sites[ currentSite ] || typeof sites[ currentSite ] !== "object" ) {
					sites[ currentSite ] = {
						images: {},
						notes: {},
						lastRunTime: {}
					};
				}

				if ( typeof sites[ currentSite ]?.images !== "object" || $.isEmptyObject( sites[ currentSite ].images ) ) {
					sites[ currentSite ].images = {};
					page.removeClass( "has-images" );
				} else {
					page.addClass( "has-images" );
				}
				if ( typeof sites[ currentSite ]?.notes !== "object" ) {
					sites[ currentSite ].notes = {};
				}
				if ( typeof sites[ currentSite ]?.lastRunTime !== "object" ) {
					sites[ currentSite ].lastRunTime = {};
				}

				callback();
			} );
		};


	page.one( "pageshow", function() {
		$( "html" ).on( "datarefresh", updateContent );

		// Fetch sensor data on page load and poll every 5s while dashboard is visible
		var sensorInterval = null;
		var sensorRefreshPending = false;
		var refreshSensors = function() {
			// Skip this tick if the previous sensor poll is still in flight. All reads share a
			// single serialized AJAX queue; without this guard a slow controller (many sensors /
			// monitors) lets each 5s tick pile up more /sl, /se and /ml requests than can drain,
			// backing up the queue and delaying every other request. Use .always so the guard is
			// released even when a request fails.
			// No polling in a background tab.
			if ( sensorRefreshPending || document.hidden ) {
				return;
			}
			sensorRefreshPending = true;

			// Fetch all sensor data: analog sensors, program adjustments, and monitors
			OSApp.Analog.updateAnalogSensor().always( function() {
				OSApp.Analog.updateProgramAdjustments().always( function() {
					OSApp.Analog.updateMonitors().always( function() {
						if ( page.hasClass( "ui-page-active" ) ) {
							OSApp.Analog.updateSensorShowArea( page );
						}
						sensorRefreshPending = false;
					} );
				} );
			} );
		};

		// Fetch sensor data immediately on page load
		refreshSensors();

		// Then poll every 5 seconds
		sensorInterval = setInterval( refreshSensors, 5000 );

		page.one( "pagehide", function() {
			$( "html" ).off( "datarefresh", updateContent );
			if ( sensorInterval ) {
				clearInterval( sensorInterval );
				sensorInterval = null;
			}
			// Force updateSensorShowArea to rebuild HTML on next visit,
			// since the DOM container is about to be destroyed.
			OSApp.Analog.lastSensorHtml = "";
			OSApp.Analog.lastSensorStructKey = "";
			page.remove();
		} );
	} );

	function begin( firstLoad ) {
		if ( !OSApp.currentSession.isControllerConnected() ) {
			return false;
		}

		cards = "";
		siteSelect = $( "#site-selector" );

		var displayOption = OSApp.ProgramView.Constants.SHOW_ZONES;
		if (Object.hasOwn(localStorage, 'displayOption'))
			displayOption = localStorage.displayOption;
		OSApp.ProgramView.updateProgramShowArea( page, displayOption & OSApp.ProgramView.Constants.SHOW_PROGRAMS );

		updateSites( function() {
			for ( i = 0; i < OSApp.currentSession.controller.stations.snames.length; i++ ) {
				if (displayOption & OSApp.ProgramView.Constants.SHOW_ZONES) {
					addCard( i );
				}
			}

			page.find( "#os-stations-list" ).html( cards );
			reorderCards();
		} );

		page.find( ".sitename" ).toggleClass( "hidden", OSApp.currentSession.local ? (OSApp.currentSession.controller.settings?.dname ? false : true) : false );
		page.find( ".sitename" ).text( getDashboardTitle() );
		page.find( ".waterlevel" ).text( OSApp.currentSession.controller.options.wl );

		OSApp.Analog.updateSensorShowArea( page );
		updateClock();

		page.on( "click", ".station-settings", showAttributes );

		page.on( "click", ".settings-weather", function() {
			OSApp.UIDom.changePage( "#os-options", {
				expandItem: "weather"
			} );
			return false;
		} );

		page.on( "click", ".card", function() {

			var el = $( this ),
				sid = OSApp.Cards.getSID( el ),
				stationGID = OSApp.Cards.getGIDValue( el ),
				currentStatus = OSApp.Stations.getStatus( sid ),
				name = OSApp.Stations.getName( sid ),
				question, dialogOptions = {};

			if ( OSApp.Stations.isMaster( sid ) ) {
				return false;
			}

			dialogOptions.type = OSApp.Constants.dialog.REMOVE_STATION;
			dialogOptions.station = sid;
			dialogOptions.gid = stationGID;

			if ( currentStatus ) {
				question = OSApp.Language._( "Do you want to stop the selected station?" );
			} else {
				if ( el.find( "span.nobr" ).length ) {
					question = OSApp.Language._( "Do you want to unschedule the selected station?" );
				} else {
					OSApp.UIDom.showDurationBox( {
						title: name,
						incrementalUpdate: false,
						maximum: 64800,
						seconds: sites[ currentSite ].lastRunTime && sites[ currentSite ].lastRunTime[ sid ] > 0 ? sites[ currentSite ].lastRunTime[ sid ] : 0,
						helptext: OSApp.Language._( "Enter a duration to manually run " ) + name,
						showQOCheckbox: OSApp.Groups.canPreempt( stationGID ) && OSApp.Stations.isSequential( sid ),
						callback: function( duration, qo ) {
							var preParam = qo ? "&qo=1" : "";
							OSApp.Firmware.sendToOS( "/cm?sid=" + sid + "&en=1&t=" + duration + preParam + "&pw=", "json" ).done( function() {

								// Update local state until next device refresh occurs.
								// The firmware sets the station bit in its main loop a few
								// seconds after /cm returns, so an immediate /js still reports
								// the station as off; mark it running optimistically (like the
								// stop path does) and re-read the status once the bit is set.
								OSApp.Stations.setPID( sid, OSApp.Constants.options.MANUAL_STATION_PID );
								OSApp.Stations.setRemainingRuntime( sid, duration );
								OSApp.Stations.setStatus( sid, 1 );
								$( "html" ).trigger( "datarefresh" );
								setTimeout( OSApp.Status.refreshStatus, 4000 );
								OSApp.Errors.showError( OSApp.Language._( "Station has been queued" ) );

								// Save run time for this station
								sites[ currentSite ].lastRunTime[ sid ] = duration;
								OSApp.Storage.set( { "sites": JSON.stringify( sites ) }, () => OSApp.Network.cloudSaveSites() );
							} );
						}
					} );
					return;
				}
			}

			OSApp.UIDom.areYouSure( question, OSApp.Stations.getName( sid ), function() {

				var shiftStations = OSApp.uiState.popupData.shift === true ? 1 : 0;

				OSApp.Firmware.sendToOS( "/cm?sid=" + sid + "&ssta=" + shiftStations + "&en=0&pw=" ).done( function() {

					// Update local state until next device refresh occurs
					OSApp.Stations.setPID( sid, 0 );
					OSApp.Stations.setRemainingRuntime( sid, 0 );
					OSApp.Stations.setStatus( sid, 0 );

					// Remove any timer associated with the station
					delete OSApp.uiState.timers[ "station-" + sid ];

					OSApp.Status.refreshStatus();
					OSApp.Errors.showError( OSApp.Language._( "Station has been stopped" ) );
				} );
			}, null, dialogOptions );
		} )

			.on( "click", "img", function() {
				var image = $( this ),
					id = image.parents( ".card" ).data( "station" ),
					hasImage = image.attr( "src" ).indexOf( "data:image/jpeg;base64" ) === -1 ? false : true;

				if ( hasImage ) {
					OSApp.UIDom.areYouSure( OSApp.Language._( "Do you want to delete the current image?" ), "", function() {
						delete sites[ currentSite ].images[ id ];
						OSApp.Storage.set( { "sites":JSON.stringify( sites ) }, () => OSApp.Network.cloudSaveSites() );
						updateContent();
					} );
				} else {
					OSApp.UIDom.getPicture( function( image ) {
						sites[ currentSite ].images[ id ] = image;
						OSApp.Storage.set( { "sites":JSON.stringify( sites ) }, () => OSApp.Network.cloudSaveSites() );
						updateContent();
					} );
				}

				return false;
			} )

			.on( {
				pagebeforeshow: function() {
					var header = OSApp.UIDom.changeHeader( {
						class: "logo",
						leftBtn: {
							icon: "bullets",
							on: function() {
								OSApp.uiState.openPanel();
								return false;
							}
						},
						rightBtn: {
							icon: "bell",
							class: "notifications",
							text: "<span class='notificationCount ui-li-count ui-btn-corner-all'>" + OSApp.uiState.notifications.length + "</span>",
							on: function() {
								OSApp.Notifications.showNotifications();
								return false;
							}
						},
						animate: ( firstLoad ? false : true )
					} );

					if ( OSApp.uiState.notifications.length === 0 ) {
						$( header[ 2 ] ).hide();
					}
				}
			} );

		$( "#sprinklers" ).remove();
		$.mobile.pageContainer.append( page );

		if ( !$.isEmptyObject( OSApp.currentSession.weather ) ) {
			OSApp.Weather.updateWeatherBox();
		}
	}

	return begin();
};

// Opens the station dialog of the station list (name and zone parameters) for one
// station from another page, e.g. crop steering. When the station page is not in
// the DOM it is built off screen: it is never shown, so its polling does not start,
// and it is removed again once the dialog has closed. onDone( found ) runs after
// the dialog closed, or at once with false when the station card was not found.
OSApp.Dashboard.editStation = function( sid, onDone ) {
	var zones = OSApp.ProgramView.Constants.SHOW_ZONES,
		built = false,
		tries = 0,
		keep, seen, timer,
		done = function( found ) {
			if ( built && !$( "#sprinklers" ).hasClass( "ui-page-active" ) ) {
				$( "#sprinklers" ).remove();
			}
			if ( typeof onDone === "function" ) {
				onDone( found );
			}
		},
		watch = function() {

			// The dialog (#stn_attrib) removes itself when it closes or is saved
			timer = setInterval( function() {
				if ( $( "#stn_attrib" ).length ) {
					seen = true;
				} else if ( seen || ++tries > 50 ) {
					clearInterval( timer );
					done( true );
				}
			}, 200 );
		},
		open = function() {
			var gear = $( "#sprinklers #attrib-" + sid );

			if ( !gear.length ) {
				if ( ++tries > 50 ) {
					done( false );
				} else {
					setTimeout( open, 100 );
				}
				return;
			}
			tries = 0;
			gear.trigger( "click" );
			watch();
		};

	if ( !$( "#sprinklers" ).length ) {

		// The dialog lives on the station cards: build them even when the
		// station list is set to show programs only
		if ( Object.hasOwn( localStorage, "displayOption" ) ) {
			keep = localStorage.displayOption;
			localStorage.displayOption = String( ( parseInt( keep, 10 ) || 0 ) | zones );
		}
		try {
			OSApp.Dashboard.displayPage();
		} finally {
			if ( typeof keep !== "undefined" ) {
				localStorage.displayOption = keep;
			}
		}
		built = true;
	}
	open();
};

OSApp.Dashboard.updateWaterLevel = function() {
	// Update the water level displayed on the dashboard
	if ( !OSApp.currentSession.controller.options ) {
		return;
	}
	$( "#water-level" ).html(OSApp.Language._( "Water Level" ) + ": <span class='waterlevel'>" + OSApp.currentSession.controller.options.wl + "</span>%");
};

OSApp.Dashboard.updateRestrictNotice = function() {
	// Swap the restriction notice displayed on the dashboard
	if ( !OSApp.currentSession.controller.settings ) {
		return;
	}
	if ( OSApp.currentSession.controller.settings?.wtrestr > 0 ) {
		$( "#restr-active" ).removeClass("hidden");
	} else {
		$( "#restr-active" ).addClass("hidden");
	}
};
