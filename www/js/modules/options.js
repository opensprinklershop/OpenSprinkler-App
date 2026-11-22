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
OSApp.Options = OSApp.Options || {};

// FIXME: please, please, please refactor me!
// Device setting management functions
OSApp.Options.showOptions = function( expandItem ) {
	var list = "",
		page = $( "<div data-role='page' id='os-options'>" +
			"<div class='ui-content' role='main'>" +
				"<div data-role='collapsibleset' id='os-options-list'>" +
				"</div>" +
				"<a class='submit preventBack' style='display:none'></a>" +
			"</div>" +
		"</div>" ),
		generateSensorOptions = function( index, sensorType, number ) {
			return "<div class='ui-field-contain'>" +
				"<fieldset data-role='controlgroup' class='ui-mini center sensor-options' data-type='horizontal'>" +
					"<legend class='left'>" + OSApp.Language._( "Sensor" ) + ( number ? " " + number + " " : " " ) + OSApp.Language._( "Type" ) + "</legend>" +
					"<input class='noselect' type='radio' name='o" + index + "' id='o" + index + "-none' value='0'" + ( sensorType === 0 ? " checked='checked'" : "" ) + ">" +
					"<label for='o" + index + "-none'>" + OSApp.Language._( "None" ) + "</label>" +
					"<input class='noselect' type='radio' name='o" + index + "' id='o" + index + "-rain' value='1'" + ( sensorType === 1 ? " checked='checked'" : "" ) + ">" +
					"<label for='o" + index + "-rain'>" + OSApp.Language._( "Rain" ) + "</label>" +
					( index === 52 ? "" : "<input class='noselect' type='radio' name='o" + index + "' id='o" + index + "-flow' value='2'" + ( sensorType === 2 ? " checked='checked'" : "" ) + ">" +
						"<label for='o" + index + "-flow'>" + OSApp.Language._( "Flow" ) + "</label>" ) +
					"<input class='noselect' type='radio' name='o" + index + "' id='o" + index + "-soil' value='3'" + ( sensorType === 3 ? " checked='checked'" : "" ) + ">" +
						"<label for='o" + index + "-soil'>" + OSApp.Language._( "Soil" ) + "</label>" +
					"<input class='noselect' type='radio' name='o" + index + "' id='o" + index + "-program' value='240'" + ( sensorType === 240 ? " checked='checked'" : "" ) + ">" +
						"<label for='o" + index + "-program'>" + OSApp.Language._( "Program Switch" ) + "</label>" +
				"</fieldset>" +
			"</div>";
		},
		normalizeWeatherAdjustmentOptions = function( methodId ) {
			var wtoButton = page.find( "#wto" ),
				currentValue,
				current,
				retainOptions = {},
				normalized;

			if ( !wtoButton.length || wtoButton.val() === undefined ) {
				return;
			}

			methodId = parseInt( methodId, 10 );
			if ( isNaN( methodId ) || methodId === 0 ) {
				return;
			}

			currentValue = wtoButton.val();
			try {
				current = currentValue ? OSApp.Utils.unescapeJSON( currentValue ) : {};
			} catch {
				current = {};
			}

			[ "pws", "key", "provider", "mda", "cali", "rainAmt", "rainDays", "minTemp", "baseETo", "elevation" ].forEach( function( key ) {
				if ( typeof current[ key ] !== "undefined" ) {
					retainOptions[ key ] = current[ key ];
				}
			} );

			normalized = $.extend( {}, OSApp.Weather.getDefaultAdjustmentOptions( methodId ), retainOptions );

			if ( currentValue !== OSApp.Utils.escapeJSON( normalized ) ) {
				wtoButton.prop( "value", OSApp.Utils.escapeJSON( normalized ) );
				header.eq( 2 ).prop( "disabled", false );
				page.find( ".submit" ).addClass( "hasChanges" );
			}
		},
		shouldSkipOptionControl = function( $item ) {
			var type = ( $item.attr( "type" ) || "" ).toLowerCase(),
				fieldContain = $item.closest( ".ui-field-contain" );

			if ( $item.is( ":disabled" ) ) {
				return true;
			}

			// The #wto button is a hidden data carrier for the weather provider and
			// weather restriction settings, which are edited through always-visible
			// controls. Its field-contain is hidden when the adjustment method is
			// Manual, so never skip it or those changes would be silently dropped.
			if ( $item.attr( "id" ) === "wto" ) {
				return false;
			}

			if ( fieldContain.length && ( fieldContain.hasClass( "hidden" ) || fieldContain.css( "display" ) === "none" ) ) {
				return true;
			}

			if ( type !== "checkbox" && type !== "radio" && $item.css( "display" ) === "none" ) {
				return true;
			}

			return false;
		},
		submitOptions = function() {
			var opt = {},
				invalid = false,
				isPi = OSApp.Firmware.isOSPi(),
				button = header.eq( 2 ),
				key;

			button.prop( "disabled", true );
			page.find( ".submit" ).removeClass( "hasChanges" );

			page.find( "#os-options-list" ).find( ":input,button" ).filter( ":not(.noselect)" ).each( function() {
				var $item = $( this ),
					id = $item.attr( "id" ),
					data = $item.val(),
					ip;

			if ( !id || ( !data && data !== "" && data !== 0 ) ) {
					return true;
				}

				if ( shouldSkipOptionControl( $item ) ) {
					return true;
				}

				// FIXME: please refactor these values to constants
				switch ( id ) {
					case "o1":
						var tz = data.split( ":" );
						tz[ 0 ] = parseInt( tz[ 0 ], 10 );
						tz[ 1 ] = parseInt( tz[ 1 ], 10 );
						tz[ 1 ] = ( tz[ 1 ] / 15 >> 0 ) / 4.0;tz[ 0 ] = tz[ 0 ] + ( tz[ 0 ] >= 0 ? tz[ 1 ] : -tz[ 1 ] );
						data = ( ( tz[ 0 ] + 12 ) * 4 ) >> 0;
						break;
					case "datetime":
						var dt = new Date( data * 1000 );

						opt.tyy = dt.getUTCFullYear();
						opt.tmm = dt.getUTCMonth();
						opt.tdd = dt.getUTCDate();
						opt.thh = dt.getUTCHours();
						opt.tmi = dt.getUTCMinutes();
						opt.ttt = Math.round( dt.getTime() / 1000 );

						return true;
					case "ip_addr":
						ip = data.split( "." );

						if ( ip === "0.0.0.0" ) {
							OSApp.Errors.showError( OSApp.Language._( "A valid IP address is required when DHCP is not used" ) );
							invalid = true;
							return false;
						}

						opt.o4 = ip[ 0 ];
						opt.o5 = ip[ 1 ];
						opt.o6 = ip[ 2 ];
						opt.o7 = ip[ 3 ];

						return true;
					case "subnet":
						ip = data.split( "." );

						if ( ip === "0.0.0.0" ) {
							OSApp.Errors.showError( OSApp.Language._( "A valid subnet address is required when DHCP is not used" ) );
							invalid = true;
							return false;
						}

						opt.o58 = ip[ 0 ];
						opt.o59 = ip[ 1 ];
						opt.o60 = ip[ 2 ];
						opt.o61 = ip[ 3 ];

						return true;
					case "gateway":
						ip = data.split( "." );

						if ( ip === "0.0.0.0" ) {
							OSApp.Errors.showError( OSApp.Language._( "A valid gateway address is required when DHCP is not used" ) );
							invalid = true;
							return false;
						}

						opt.o8 = ip[ 0 ];
						opt.o9 = ip[ 1 ];
						opt.o10 = ip[ 2 ];
						opt.o11 = ip[ 3 ];

						return true;
					case "dns":
						ip = data.split( "." );

						if ( ip === "0.0.0.0" ) {
							OSApp.Errors.showError( OSApp.Language._( "A valid DNS address is required when DHCP is not used" ) );
							invalid = true;
							return false;
						}

						opt.o44 = ip[ 0 ];
						opt.o45 = ip[ 1 ];
						opt.o46 = ip[ 2 ];
						opt.o47 = ip[ 3 ];

						return true;
					case "ntp_addr":
						ip = data.split( "." );

						opt.o32 = ip[ 0 ];
						opt.o33 = ip[ 1 ];
						opt.o34 = ip[ 2 ];
						opt.o35 = ip[ 3 ];

						return true;
					case "wtkey":
						return true;
					case "wtpws":
						return true;
					case "wto":
						data = OSApp.Utils.escapeJSON( $.extend( {}, OSApp.Utils.unescapeJSON( data ), { key: page.find( "#wtkey" ).val() } ) );

						if ( OSApp.Utils.escapeJSON( OSApp.currentSession.controller.settings.wto ) === data ) {
							return true;
						}
						break;
					case "mqtt":
						if ( OSApp.Utils.escapeJSON( OSApp.currentSession.controller.settings.mqtt ) === data ) {
							return true;
						}
						break;
					case "influxdb":
						if ( OSApp.Utils.escapeJSON( OSApp.currentSession.controller.settings.influxdb ) === data ) {
							return true;
						}
						break;
					case "email":
						if ( OSApp.Utils.escapeJSON( OSApp.currentSession.controller.settings.email ) === data ) {
							return true;
						}
						break;
					case "push-en":
					case "push-endpoint":
						return true;
					case "otc":
						if ( OSApp.Utils.escapeJSON( OSApp.currentSession.controller.settings.otc ) === data ) {
							return true;
						}
						break;
					case "isMetric":
						OSApp.currentDevice.isMetric = $item.is( ":checked" );
						OSApp.Storage.set( { isMetric: OSApp.currentDevice.isMetric } );
						return true;
					case "is24Hour":
						OSApp.uiState.is24Hour = $item.is( ":checked" );
						OSApp.Storage.set( { "is24Hour": OSApp.uiState.is24Hour } );
						if ( OSApp.DeviceConfig && OSApp.DeviceConfig.saveSetting ) {
							OSApp.DeviceConfig.saveSetting( "is24Hour", OSApp.uiState.is24Hour );
						}
						return true;
					case "groupView":
						OSApp.uiState.groupView = $item.is( ":checked" );
						OSApp.Storage.set( { "groupView": OSApp.uiState.groupView } );
						return true;
					case "sortByStationName":
						OSApp.uiState.sortByStationName = $item.is( ":checked" );
						OSApp.Storage.set( { "sortByStationName": OSApp.uiState.sortByStationName } );
						return true;
					case "o12":
						if ( !isPi ) {
							opt.o12 = data & 0xff;
							opt.o13 = ( data >> 8 ) & 0xff;
						}
						return true;
					case "o17":
						if ( typeof OSApp.currentSession.controller.options.sdt !== "undefined" &&
							parseInt( data, 10 ) === parseInt( OSApp.currentSession.controller.options.sdt, 10 ) ) {
							return true;
						}
						break;
					case "o49":
						opt.o49 = data & 0xff;
						opt.o65 = ( data >> 8 ) & 0xff;
						opt.o76 = ( data >> 16 ) & 0xff;
						return true;
					case "o31":
						if ( parseInt( data ) === 3 && !OSApp.Utils.unescapeJSON( $( "#wto" )[ 0 ].value ).baseETo ) {
							OSApp.Errors.showError( OSApp.Language._( "You must specify a baseline ETo adjustment method option to use the ET adjustment method." ) );
							invalid = true;
							return false;
						}

						var restrict = page.find( "#weatherRestriction" );
						if ( restrict.length && !restrict.cali ) {
							data = OSApp.Weather.setRestriction( parseInt( restrict.val() ), data );
						}
						break;
					case "weatherRestriction":
						return true;
					case "weatherSelect":
						return true;
					case "mda":
						return true;
					case "displayOption":
						localStorage.setItem( "displayOption", data );
						if ( OSApp.DeviceConfig && OSApp.DeviceConfig.saveSetting ) {
							OSApp.DeviceConfig.saveSetting( "displayOption", data );
						}
						return true;
					case "tpdv":
						// Value comes from a type=range slider, whose .val() is always
						// locale-independent (period), so parse it as a plain float.
						var v = parseFloat( data );
						if ( isNaN( v ) ) {
								v = 0;
						}
						opt.tpdv = Math.round( v * 10 );
						return true;
					case "o18":
					case "o37":
						if ( parseInt( data ) > ( parseInt( page.find( "#o15" ).val() ) + 1 ) * 8 ) {
							data = 0;
						}
						break;
					case "o41":
						var pulseDivisorInput = parseInt( page.find( "#o80" ).val(), 10 );
						var pulseRate100;

						if ( pulseDivisorInput > 1 ) {
							pulseRate100 = Math.round( parseFloat( data ) * 100 );
							if ( isNaN( pulseRate100 ) || pulseRate100 < 1 ) {
								pulseRate100 = 1;
							}
						} else {
							if ( page.find( "#o41-units" ).val() === "gallon" ) {
								data = data * 3.78541;
							}

							pulseRate100 = Math.round( parseFloat( data ) * 100 );
							if ( isNaN( pulseRate100 ) || pulseRate100 < 1 ) {
								pulseRate100 = 1;
							}
						}

						if ( pulseRate100 > 0xffff ) {
							pulseRate100 = 0xffff;
						}

						opt.o41 = pulseRate100 & 0xff;
						opt.o42 = ( pulseRate100 >> 8 ) & 0xff;
						return true;
					case "o80":
						data = parseInt( data, 10 );
						if ( isNaN( data ) || data < 1 ) {
							data = 1;
						}
						opt.o80 = data & 0xff;
						opt.o81 = ( data >> 8 ) & 0xff;
						return true;
					case "o2":
					case "o3":
					case "o14":
					case "o16":
					case "o21":
					case "o22":
					case "o25":
					case "o36":
					case "o48":
					case "o50":
					case "o51":
					case "o52":
					case "o53":
					case "o79":
					case "o82":
						data = $item.is( ":checked" ) ? 1 : 0;
						break;
				}
				if ( isPi ) {
					if ( id === "loc" || id === "lg" ) {
						id = "o" + id;
					} else {
						key = /\d+/.exec( id );
						id = "o" + Object.keys( OSApp.Constants.keyIndex ).find( function( index ) { return OSApp.Constants.keyIndex[ index ] === key; } );
					}
				}

				// Because the firmware has a bug regarding spaces, let us replace them out now with a compatible separator
				if ( id === "loc" ) {
					data = data.replace( /\s/g, "_" );
				}

				opt[ id ] = data;
			} );

			if ( invalid ) {
				button.prop( "disabled", false );
				page.find( ".submit" ).addClass( "hasChanges" );
				return;
			}
			if ( typeof OSApp.currentSession.controller.options.fpr0 !== "undefined" ) {
				if ( typeof OSApp.currentSession.controller.options.urs !== "undefined" ) {
					opt.o21 = page.find( "input[name='o21'][type='radio']:checked" ).val();
				} else {
					if ( typeof OSApp.currentSession.controller.options.sn1t !== "undefined" ) {
						opt.o50 = page.find( "input[name='o50'][type='radio']:checked" ).val();
					}

					if ( typeof OSApp.currentSession.controller.options.sn2t !== "undefined" ) {
						opt.o52 = page.find( "input[name='o52'][type='radio']:checked" ).val();
					}
				}
			}

			opt = OSApp.Utils.transformKeys( opt );
			$.mobile.loading( "show" );

			OSApp.Firmware.sendToOS( "/co?pw=&" + $.param( opt ) ).done( function() {
				$.mobile.document.one( "pageshow", function() {
					OSApp.Errors.showError( OSApp.Language._( "Settings have been saved" ) );
				} );
				OSApp.UIDom.goBack();
				OSApp.Sites.updateController( OSApp.Weather.updateWeather );
			} ).fail( function() {
				button.prop( "disabled", false );
				page.find( ".submit" ).addClass( "hasChanges" );
			} );
		},
		header = OSApp.UIDom.changeHeader( {
			title: OSApp.Language._( "Edit Options" ),
			leftBtn: {
				icon: "carat-l",
				text: OSApp.Language._( "Back" ),
				class: "ui-toolbar-back-btn",
				on: OSApp.UIDom.checkChangesBeforeBack
			},
			rightBtn: {
				icon: "check",
				text: OSApp.Language._( "Submit" ),
				class: "submit",
				on: submitOptions
			}

		} ),
		timezones, tz, i;

	page.find( ".submit" ).on( "click", submitOptions );
	// Snap Target PD Voltage slider to 0 or ≥5.0 V
	page.on("input change", "#tpdv", function() {
		let v = parseFloat(this.value);
		if (v > 0 && v < 5) {
			// Decide which side to snap to: closer to 0 or 5
			this.value = (v < 2.5) ? 0 : 5.0;
			$(this).slider("refresh"); // update the UI
		}
	});
	list = "<fieldset data-role='collapsible'" + ( typeof expandItem !== "string" || expandItem === "system" ? " data-collapsed='false'" : "" ) + ">" +
		"<legend>" + OSApp.Language._( "System" ) + "</legend>";

	if ( typeof OSApp.currentSession.controller.options.ntp !== "undefined" ) {
		list += "<div class='ui-field-contain datetime-input'><label for='datetime'>" + OSApp.Language._( "Device Time" ) + "</label>" +
			"<button " + ( OSApp.currentSession.controller.options.ntp ? "disabled " : "" ) + "data-mini='true' id='datetime' " +
				"value='" + ( OSApp.currentSession.controller.settings.devt + ( new Date( OSApp.currentSession.controller.settings.devt * 1000 ).getTimezoneOffset() * 60 ) ) + "'>" +
			OSApp.Dates.dateToString( new Date( OSApp.currentSession.controller.settings.devt * 1000 ) ).slice( 0, -3 ) + "</button></div>";
	}

	if ( !OSApp.Firmware.isOSPi() && typeof OSApp.currentSession.controller.options.tz !== "undefined" ) {
		timezones = [ "-12:00", "-11:30", "-11:00", "-10:00", "-09:30", "-09:00", "-08:30", "-08:00", "-07:00", "-06:00",
			"-05:00", "-04:30", "-04:00", "-03:30", "-03:00", "-02:30", "-02:00", "+00:00", "+01:00", "+02:00", "+03:00",
			"+03:30", "+04:00", "+04:30", "+05:00", "+05:30", "+05:45", "+06:00", "+06:30", "+07:00", "+08:00", "+08:45",
			"+09:00", "+09:30", "+10:00", "+10:30", "+11:00", "+11:30", "+12:00", "+12:45", "+13:00", "+13:45", "+14:00" ];

		tz = OSApp.currentSession.controller.options.tz - 48;
		tz = ( ( tz >= 0 ) ? "+" : "-" ) + OSApp.Utils.pad( ( Math.abs( tz ) / 4 >> 0 ) ) + ":" + ( ( Math.abs( tz ) % 4 ) * 15 / 10 >> 0 ) + ( ( Math.abs( tz ) % 4 ) * 15 % 10 );
		list += "<div class='ui-field-contain'><label for='o1' class='select'>" + OSApp.Language._( "Timezone" ) + "</label>" +
			"<select " + ( typeof OSApp.currentSession.weather === "object" ? "disabled='disabled' " : "" ) + "data-mini='true' id='o1'>";

		for ( i = 0; i < timezones.length; i++ ) {
			list += "<option " + ( ( timezones[ i ] === tz ) ? "selected" : "" ) + " value='" + timezones[ i ] + "'>" + timezones[ i ] + "</option>";
		}
		list += "</select></div>";
	}

	list += "<div class='ui-field-contain'>" +
		"<label for='loc'>" + OSApp.Language._( "Location" ) + "</label>" +
		"<button data-mini='true' id='loc' value='" + ( OSApp.currentSession.controller.settings.loc.trim() === "''" ? OSApp.Language._( "Not specified" ) : OSApp.currentSession.controller.settings.loc ) + "'>" +
			"<span>" + OSApp.currentSession.controller.settings.loc + "</span>" +
			"<a class='ui-btn btn-no-border ui-btn-icon-notext ui-icon-edit ui-btn-corner-all edit-loc'></a>" +
			"<a class='ui-btn btn-no-border ui-btn-icon-notext ui-icon-delete ui-btn-corner-all clear-loc'></a>" +
		"</button></div>";

       list += "<div class='center ui-field-contain' data-type='horizontal'>";
               if ( typeof OSApp.currentSession.controller.options.lg !== "undefined" ) {
                       list += "<label></label>" +
					   "<label for='o36'>" + OSApp.Language._( "Enable Logging" ) + "</label>" +
					   "<input data-mini='true' id='o36' type='checkbox' " + ( ( OSApp.currentSession.controller.options.lg === 1 ) ? "checked='checked'" : "" ) + ">";
               }
       list += "</div>";

       if ( typeof OSApp.currentSession.controller.options.wims !== "undefined" &&
                       !OSApp.Firmware.isOSPi() ) {
               list += "<label for='o82'><input data-mini='true' id='o82' type='checkbox' " +
                               ( ( OSApp.currentSession.controller.options.wims === 1 ) ? "checked='checked'" : "" ) + ">" +
                       OSApp.Language._( "WiFi Power Saving" ) +
                       "<button data-helptext='" +
                               OSApp.Language._( "Enables WiFi modem sleep to lower power consumption and reduce self-heating, which can improve reception with weak signals. Leave disabled if you experience connection drops during continuous operation." ) +
                               "' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button></label>";
       }

       // Web UI stored on the controller (firmware >= 2.4.0(231), ESP32 / OSPi):
       // source selection (uisr), fallback (uifb) and installation via /ul.
       if ( typeof OSApp.currentSession.controller.options.uisr !== "undefined" &&
                       OSApp.currentSession.controller.settings && typeof OSApp.currentSession.controller.settings.uiv !== "undefined" ) {
               var uisr = OSApp.currentSession.controller.options.uisr,
                       uiv = ( OSApp.currentSession.controller.settings && OSApp.currentSession.controller.settings.uiv ) ||
                               OSApp.currentSession.controller.options.uiv || "";
               list += "<div class='ui-field-contain'><label for='o83' class='select'>" + OSApp.Language._( "Web UI Source" ) +
                       "<button data-helptext='" +
                               OSApp.Language._( "The external server is faster; the copy stored on the controller is used when the controller has no Internet access (offline operation)." ) +
                               "' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button></label>" +
                       "<select data-mini='true' id='o83'>" +
                               "<option value='0'" + ( uisr === 0 ? " selected" : "" ) + ">" + OSApp.Language._( "External server, controller copy when offline" ) + "</option>" +
                               "<option value='1'" + ( uisr === 1 ? " selected" : "" ) + ">" + OSApp.Language._( "Always the controller copy" ) + "</option>" +
                               "<option value='2'" + ( uisr === 2 ? " selected" : "" ) + ">" + OSApp.Language._( "External server only" ) + "</option>" +
                       "</select></div>";
               list += "<div class='ui-field-contain'><label for='o84'>" + OSApp.Language._( "Switch to the controller copy after (seconds)" ) +
                       "<button data-helptext='" +
                               OSApp.Language._( "Seconds the browser waits for the external interface before it loads the copy from the controller. 0 = only when the external server reports an error." ) +
                               "' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button></label>" +
                       "<input data-mini='true' type='number' pattern='[0-9]*' min='0' max='60' id='o84' value='" +
                               parseInt( OSApp.currentSession.controller.options.uifb || 0, 10 ) + "'></div>";
               list += "<div class='ui-field-contain'><label>" + OSApp.Language._( "Web UI on controller" ) + "</label>" +
                       "<span id='ui-local-status'>" + OSApp.Utils.htmlEscape( uiv || OSApp.Language._( "not installed" ) ) + "</span> " +
                       "<button class='noselect' data-mini='true' data-inline='true' id='ui-local-install'>" + OSApp.Language._( "Install/update" ) + "</button></div>";
       }

       list += "</fieldset><fieldset data-role='collapsible'" +
               ( typeof expandItem === "string" && expandItem === "app" ? " data-collapsed='false'" : "" ) + ">" +
               "<legend>" + OSApp.Language._( "App Settings" ) + "</legend>" +
               "<p class='small'>" + OSApp.Language._( "These settings are stored locally with the application and do not affect the controller. Changes are saved automatically." ) + "</p>";

       list += "<div class='center' data-role='controlgroup' data-type='horizontal'>";
               list += "<label for='isMetric'><input data-mini='true' class='noselect' id='isMetric' type='checkbox' " + ( OSApp.currentDevice.isMetric ? "checked='checked'" : "" ) + ">" +
                       OSApp.Language._( "Use Metric" ) + "</label>";

               list += "<label for='is24Hour'><input data-mini='true' id='is24Hour' type='checkbox' " + ( OSApp.uiState.is24Hour ? "checked='checked'" : "" ) + ">" +
                       OSApp.Language._( "Use 24 Hour Time" ) + "</label>";
       list += "</div>";

       list += "<div data-role='controlgroup' data-type='horizontal' style='text-align:center'>";
               if ( OSApp.Supported.groups() ) {
                       list += "<label for='groupView'><input data-mini='true' class='noselect' id='groupView' type='checkbox' " + ( OSApp.uiState.groupView ? "checked='checked'" : "" ) + ">" +
                       OSApp.Language._( "Order Stations by Groups" ) + "</label>";
               }

               list += "<label for='sortByStationName'><input data-mini='true' class='noselect' id='sortByStationName' type='checkbox' " + ( OSApp.uiState.sortByStationName ? "checked='checked'" : "" ) + ">" +
               OSApp.Language._( "Order Stations by Name" ) + "</label>";
       list += "</div>";

       list += "<div data-role='controlgroup' data-type='horizontal' style='text-align:center'>";
               var showDisabled = OSApp.Storage.getItemSync( "showDisabled" ) === "true";
               var showStationNum = OSApp.Storage.getItemSync( "showStationNum" ) === "true";
               list += "<label for='showDisabled'><input data-mini='true' class='noselect' id='showDisabled' type='checkbox' " + ( showDisabled ? "checked='checked'" : "" ) + ">" +
                       OSApp.Language._( "Show Disabled" ) + "</label>";

               list += "<label for='showStationNum'><input data-mini='true' class='noselect' id='showStationNum' type='checkbox' " + ( showStationNum ? "checked='checked'" : "" ) + ">" +
                       OSApp.Language._( "Show Station Number" ) + "</label>";
       list += "</div>";


	//Select Zone/Program display options:
	var displayOption = OSApp.ProgramView.Constants.SHOW_ZONES;
	if (Object.prototype.hasOwnProperty.call(localStorage, "displayOption"))
		displayOption = localStorage.displayOption;
	let sel = new Array(4).fill("");
	sel[displayOption] = " selected='selected'";
	list += "<div class='ui-field-contain'>"+
		"<label for='displayOption'>"+OSApp.Language._( "Mainpage display" )+"</label>" +
		"<select name='displayOption' id='displayOption' data-mini='true'>"+
		"<option value='0'"+sel[0]+">"+OSApp.Language._( "Hide all")+"</option>"+
		"<option value='1'"+sel[1]+">"+OSApp.Language._( "Show Zones")+"</option>"+
		"<option value='2'"+sel[2]+">"+OSApp.Language._( "Show Programs")+"</option>"+
		"<option value='3'"+sel[3]+">"+OSApp.Language._( "Show all")+"</option>"+
		"</select></div>";

	//AI assistant on/off (floating assistant button)
	// Read the stored value directly: on the controller-hosted page the assistant
	// module is lazy-loaded, and "module missing" must not render as "On"
	// (ticket QRH-T17-TBNL). Same source as ui-dom.js (osai_enabled, "0" = off).
	var aiEnabled = localStorage.getItem( "osai_enabled" ) !== "0";
	list += "<div class='ui-field-contain'>" +
		"<label for='aiAssistantEnabled'>" + OSApp.Language._( "AI Assistant" ) +
			"<button data-helptext='" +
				OSApp.Language._( "Shows a floating AI assistant button that lets you configure your OpenSprinkler using natural language. Turn off to hide it completely." ) +
				"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
		"</label>" +
		"<select name='aiAssistantEnabled' id='aiAssistantEnabled' data-role='flipswitch' data-mini='true'>" +
			"<option value='0'" + ( aiEnabled ? "" : " selected='selected'" ) + ">" + OSApp.Language._( "Off" ) + "</option>" +
			"<option value='1'" + ( aiEnabled ? " selected='selected'" : "" ) + ">" + OSApp.Language._( "On" ) + "</option>" +
		"</select></div>";

	list += "</fieldset><fieldset data-role='collapsible'" +
		( typeof expandItem === "string" && expandItem === "master" ? " data-collapsed='false'" : "" ) + ">" +
		"<legend>" + OSApp.Language._( "Configure Master" ) + "</legend>";

	if ( typeof OSApp.currentSession.controller.options.mas !== "undefined" ) {
		list += "<div class='ui-field-contain ui-field-no-border'><label for='o18' class='select'>" +
				OSApp.Language._( "Master Station" ) + " " + ( typeof OSApp.currentSession.controller.options.mas2 !== "undefined" ? "1" : "" ) +
			"</label><select data-mini='true' id='o18'><option value='0'>" + OSApp.Language._( "None" ) + "</option>";

		for ( i = 0; i < OSApp.currentSession.controller.stations.snames.length; i++ ) {
			list += "<option " + ( ( OSApp.Stations.isMaster( i ) === 1 ) ? "selected" : "" ) + " value='" + ( i + 1 ) + "'>" +
				OSApp.Stations.getName( i ) + "</option>";
		}
		list += "</select></div>";

		if ( typeof OSApp.currentSession.controller.options.mton !== "undefined" ) {
			list += "<div " + ( OSApp.currentSession.controller.options.mas === 0 ? "style='display:none' " : "" ) +
				"class='ui-field-no-border ui-field-contain duration-field'><label for='o19'>" +
					OSApp.Language._( "Master On Adjustment" ) +
				"</label><button data-mini='true' id='o19' value='" + OSApp.currentSession.controller.options.mton + "'>" + OSApp.currentSession.controller.options.mton + "s</button></div>";
		}

		if ( typeof OSApp.currentSession.controller.options.mtof !== "undefined" ) {
			list += "<div " + ( OSApp.currentSession.controller.options.mas === 0 ? "style='display:none' " : "" ) +
				"class='ui-field-no-border ui-field-contain duration-field'><label for='o20'>" +
					OSApp.Language._( "Master Off Adjustment" ) +
				"</label><button data-mini='true' id='o20' value='" + OSApp.currentSession.controller.options.mtof + "'>" + OSApp.currentSession.controller.options.mtof + "s</button></div>";
		}
	}

	if ( typeof OSApp.currentSession.controller.options.mas2 !== "undefined" ) {
		list += "<hr style='width:95%' class='content-divider'>";

		list += "<div class='ui-field-contain ui-field-no-border'><label for='o37' class='select'>" +
				OSApp.Language._( "Master Station" ) + " 2" +
			"</label><select data-mini='true' id='o37'><option value='0'>" + OSApp.Language._( "None" ) + "</option>";

		for ( i = 0; i < OSApp.currentSession.controller.stations.snames.length; i++ ) {
			list += "<option " + ( ( OSApp.Stations.isMaster( i ) === 2 ) ? "selected" : "" ) + " value='" + ( i + 1 ) + "'>" + OSApp.Utils.htmlEscape( OSApp.Stations.getName( i ) ) +
				"</option>";
		}

		list += "</select></div>";

		if ( typeof OSApp.currentSession.controller.options.mton2 !== "undefined" ) {
			list += "<div " + ( OSApp.currentSession.controller.options.mas2 === 0 ? "style='display:none' " : "" ) +
				"class='ui-field-no-border ui-field-contain duration-field'><label for='o38'>" +
					OSApp.Language._( "Master On Adjustment" ) +
				"</label><button data-mini='true' id='o38' value='" + OSApp.currentSession.controller.options.mton2 + "'>" + OSApp.currentSession.controller.options.mton2 + "s</button></div>";
		}

		if ( typeof OSApp.currentSession.controller.options.mtof2 !== "undefined" ) {
			list += "<div " + ( OSApp.currentSession.controller.options.mas2 === 0 ? "style='display:none' " : "" ) +
				"class='ui-field-no-border ui-field-contain duration-field'><label for='o39'>" +
					OSApp.Language._( "Master Off Adjustment" ) +
				"</label><button data-mini='true' id='o39' value='" + OSApp.currentSession.controller.options.mtof2 + "'>" + OSApp.currentSession.controller.options.mtof2 + "s</button></div>";
		}
	}

	list += "</fieldset><fieldset data-role='collapsible'" +
		( typeof expandItem === "string" && expandItem === "station" ? " data-collapsed='false'" : "" ) + "><legend>" +
		OSApp.Language._( "Station Handling" ) + "</legend>";

	if ( typeof OSApp.currentSession.controller.options.ginv !== "undefined" ) {
		list += "<label for='o79'><input data-mini='true' id='o79' type='checkbox' " +
				( ( OSApp.currentSession.controller.options.ginv === 1 ) ? "checked='checked'" : "" ) + ">" +
			OSApp.Language._( "Invert Group Scheduling" ) +
			"<button data-helptext='" +
				OSApp.Language._( "When enabled: Stations in the same group run parallel, different groups sequential, group P always sequential. When disabled: traditional sequential behavior per group." ) +
				"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button></label>";
	}

	if ( typeof OSApp.currentSession.controller.options.ext !== "undefined" ) {
		list += "<div class='ui-field-contain'><label for='o15' class='select'>" +
			OSApp.Language._( "Number of Stations" ) +
			( typeof OSApp.currentSession.controller.options.dexp === "number" && OSApp.currentSession.controller.options.dexp < 255 && OSApp.currentSession.controller.options.dexp >= 0 ? " <span class='nobr'>(" +
				( OSApp.currentSession.controller.options.dexp * 8 + 8 ) + " " + OSApp.Language._( "available" ) + ")</span>" : "" ) +
			"</label><select data-mini='true' id='o15'>";

		for ( i = 0; i <= ( OSApp.currentSession.controller.options.mexp || 5 ); i++ ) {
			list += "<option " + ( ( OSApp.currentSession.controller.options.ext === i ) ? "selected" : "" ) + " value='" + i + "'>" + ( i * 8 + 8 ) + " " + OSApp.Language._( "stations" ) +
				"</option>";
		}
		list += "</select></div>";
	}

       if ( typeof OSApp.currentSession.controller.options.sdt !== "undefined" ) {
               list += "<div class='ui-field-contain duration-field'><label for='o17'>" + OSApp.Language._( "Station Delay" ) + "</label>" +
                       "<button data-mini='true' id='o17' value='" + OSApp.currentSession.controller.options.sdt + "'>" +
                               OSApp.Dates.dhms2str( OSApp.Dates.sec2dhms( OSApp.currentSession.controller.options.sdt ) ) +
                       "</button></div>";
       }

       if ( typeof OSApp.currentSession.controller.options.seq !== "undefined" ) {
               list += "<label for='o16'><input data-mini='true' id='o16' type='checkbox' " +
                               ( ( OSApp.currentSession.controller.options.seq === 1 ) ? "checked='checked'" : "" ) + ">" +
                       OSApp.Language._( "Sequential" ) + "</label>";
       }

	list += "</fieldset><fieldset data-role='collapsible'" +
		( typeof expandItem === "string" && expandItem === "weather" ? " data-collapsed='false'" : "" ) + ">" +
		"<legend>" + OSApp.Language._( "Weather and Sensors" ) + "</legend>";

	if ( typeof OSApp.currentSession.controller.options.uwt !== "undefined" ) {
		list += "<div class='ui-field-contain'><label for='o31' class='select'>" + OSApp.Language._( "Adjustment Method" ) +
				"<button data-helptext='" +
					OSApp.Language._( "Weather adjustment retrieves data from the chosen provider and applies the selected method to determine the watering percentage." ) +
					"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
			"</label><select data-mini='true' id='o31'>";
		for ( i = 0; i < OSApp.Weather.getAdjustmentMethod().length; i++ ) {
			var adjustmentMethod = OSApp.Weather.getAdjustmentMethod()[ i ];

			list += "<option " + ( ( adjustmentMethod.id === OSApp.Weather.getCurrentAdjustmentMethodId() ) ? "selected" : "" ) + " value='" + adjustmentMethod.id + "'>" + OSApp.Language._(adjustmentMethod.name) + "</option>";
		}
		list += "</select></div>";

		if ( typeof OSApp.currentSession.controller?.settings?.wto === "object" ) {
			const method = OSApp.Weather.getCurrentAdjustmentMethodId();
			list += "<div class='ui-field-contain" + ( method === 3 || method === 1 ? "" : " hidden" ) + "'><label for='historic'></label>" +
				"<label for='historic' id='mdaLabel'>" +
					"<button data-helptext='" +
						OSApp.Language._( "Uses multiple days of historical weather data to calculate ETo or Zimmerman watering percentage for programs that run on a regular interval." ) +
						"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
					"<input data-mini='true' id='mda' type='checkbox' " + ( ( OSApp.currentSession.controller.settings.wto.mda === 100 ) ? "checked='checked'" : "" ) + ">" + OSApp.Language._( "Adjust Interval Programs Using Multiple Days of Weather Data" ) + "</label></div>";
			list += "<div class='ui-field-contain" + ( method === 0  ? " hidden" : "" ) + "'><label for='wto'>" + OSApp.Language._( "Adjustment Method Options" ) + "</label>" +
				"<button data-mini='true' id='wto' value='" + OSApp.Utils.htmlEscape( OSApp.Utils.escapeJSON( OSApp.currentSession.controller.settings.wto ) ) + "'>" +
					OSApp.Language._( "Tap to Configure" ) +
				"</button></div>";
		}

		if ( OSApp.Supported.restrictions() ) {
			var wto = OSApp.currentSession.controller.settings.wto;
			list += "<div class='ui-field-contain'><label for='weatherRestriction' class='select'>" + OSApp.Language._( "Weather Restrictions" ) +
				"<button data-helptext='" + OSApp.Language._( "Prevents watering when the selected restrictions are met." ) +
					"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
				"</label>" +
				"<button data-mini='true' id='weatherRestriction' " +
					( ( ( typeof wto.rainDays !== "undefined" && typeof wto.rainAmt !== "undefined" && wto.rainDays > 0 && wto.rainAmt > 0 ) || ( typeof wto.minTemp !== "undefined" && wto.minTemp !== -40 ) || ( typeof wto.cali !== "undefined" && wto.cali ) ) ? "class='blue' " : "" ) +
					"value='" + OSApp.Utils.htmlEscape( OSApp.Utils.escapeJSON( OSApp.currentSession.controller.settings.wto ) ) + "'>" +
						OSApp.Language._( "Tap to Configure" ) +
				"</button></div>";
		} else {
			list += "<div class='ui-field-contain'><label for='weatherRestriction' class='select'>" + OSApp.Language._( "Weather Restrictions" ) +
					"<button data-helptext='" + OSApp.Language._( "Prevents watering when the selected restriction is met." ) +
						"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
				"</label>" +
				"<select data-mini='true' class='noselect' id='weatherRestriction'>";

			for ( i = 0; i < 2; i++ ) {
				var restrict = OSApp.Weather.getRestriction( i );
				list += "<option " + ( restrict.isCurrent === true ? "selected" : "" ) + " value='" + i + "'>" + restrict.name + "</option>";
			}
			list += "</select></div>";
		}
	}

		if ( typeof OSApp.currentSession.controller?.settings?.wsp !== "undefined" ) {
			list += "<div class='ui-field-contain'><label for='weatherSelect' class='select'>" + OSApp.Language._( "Weather Data Provider" ) +
					"<button data-helptext='" +
						OSApp.Language._( "Select your preferred weather service provider." ) +
						"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
				"</label><select data-mini='true' id='weatherSelect'>";
			for ( i = 0; i < OSApp.Constants.weather.PROVIDERS.length; i++ ) {
				var weatherProvider = OSApp.Weather.getWeatherProviderById( i );
				list += "<option " + ( ( weatherProvider.id === OSApp.currentSession.controller.settings.wto.provider ) ? "selected" : "" ) + " value='" + weatherProvider.id + "'>" + weatherProvider.name + "</option>";
			}
			list += "</select></div>";
		}

		if ( OSApp.Supported.verifyWeatherAPIKey() ) {
			list += "<div class='ui-field-contain" + ( OSApp.Weather.getCurrentWeatherProvider().needsKey ? "" : " hidden" ) + "'><label for='wtkey'>" + OSApp.Language._( "Weather API Key" ) +
				"<button data-helptext='" +
				OSApp.Language._( "Please enter an API key for your selected weather provider." ) +
					"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
			"</label>" +
			"<table>" +
				"<tr style='width:100%;vertical-align: top;'>" +
					"<td style='width:100%'>" +
						"<div class='" +
							( ( OSApp.currentSession.controller.settings.wto.key && OSApp.currentSession.controller.settings.wto.key !== "" ) ? "" : "red " ) +
							"ui-input-text controlgroup-textinput ui-btn ui-body-inherit ui-corner-all ui-mini ui-shadow-inset ui-input-has-clear'>" +
								"<input data-role='none' data-mini='true' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false' " +
									"type='text' id='wtkey' value='" + OSApp.Utils.htmlEscape( OSApp.currentSession.controller.settings.wto.key || "" ) + "'>" +
								"<a href='#' tabindex='-1' aria-hidden='true' data-helptext='" + OSApp.Language._( "An invalid API key has been detected." ) +
									"' class='hidden help-icon ui-input-clear ui-btn ui-icon-alert ui-btn-icon-notext ui-corner-all'>" +
								"</a>" +
						"</div>" +
					"</td>" +
					"<td><button class='noselect' data-mini='true' id='verify-api'>" + OSApp.Language._( "Verify" ) + "</button></td>" +
				"</tr>" +
			"</table></div>";

			// Weather Underground station: lets the user enter a PWS station ID,
			// look it up and (if available) adopt its GPS coordinates as location.
			var isWUProvider = OSApp.Weather.getCurrentWeatherProvider().id === "WU";
			list += "<div class='ui-field-contain pws-field" + ( isWUProvider ? "" : " hidden" ) + "'><label for='wtpws'>" + OSApp.Language._( "Weather Station ID" ) +
				"<button data-helptext='" +
				OSApp.Language._( "Enter a Weather Underground PWS station ID, then tap Fetch to verify it and use its location." ) +
					"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
			"</label>" +
			"<table>" +
				"<tr style='width:100%;vertical-align: top;'>" +
					"<td style='width:100%'>" +
						"<div class='ui-input-text controlgroup-textinput ui-btn ui-body-inherit ui-corner-all ui-mini ui-shadow-inset ui-input-has-clear'>" +
								"<input data-role='none' data-mini='true' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false' " +
									"type='text' id='wtpws' value='" + OSApp.Utils.htmlEscape( OSApp.currentSession.controller.settings.wto.pws || "" ) + "'>" +
								"<a href='#' tabindex='-1' aria-hidden='true' data-helptext='" + OSApp.Language._( "The weather station could not be found." ) +
									"' class='hidden help-icon ui-input-clear ui-btn ui-icon-alert ui-btn-icon-notext ui-corner-all'>" +
								"</a>" +
						"</div>" +
					"</td>" +
					"<td><button class='noselect' data-mini='true' id='fetch-pws'>" + OSApp.Language._( "Fetch" ) + "</button></td>" +
				"</tr>" +
			"</table></div>";
		}

	if ( typeof OSApp.currentSession.controller.options.wl !== "undefined" ) {
		list += "<div class='ui-field-contain duration-field'><label for='o23'>" + OSApp.Language._( "% Watering" ) +
				"<button data-helptext='" +
					OSApp.Language._( "The watering percentage scales station run times by the set value." ) +
					"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
			"</label><button " + ( ( OSApp.currentSession.controller.options.uwt && OSApp.Weather.getCurrentAdjustmentMethodId() > 0 ) ? "disabled='disabled' " : "" ) +
				"data-mini='true' id='o23' value='" + OSApp.currentSession.controller.options.wl + "'>" + OSApp.currentSession.controller.options.wl + "%</button></div>";
	}

	if ( typeof OSApp.currentSession.controller.options.urs !== "undefined" || typeof OSApp.currentSession.controller.options.sn1t !== "undefined" ) {
		if ( typeof OSApp.currentSession.controller.options.fpr0 !== "undefined" ) {
			list += typeof OSApp.currentSession.controller.options.urs !== "undefined" ? generateSensorOptions( OSApp.Constants.keyIndex.urs, OSApp.currentSession.controller.options.urs ) :
					( typeof OSApp.currentSession.controller.options.sn1t !== "undefined" ? generateSensorOptions( OSApp.Constants.keyIndex.sn1t, OSApp.currentSession.controller.options.sn1t, 1 ) : "" );
		} else {
			list += "<label for='o21'>" +
				"<input data-mini='true' id='o21' type='checkbox' " + ( ( OSApp.currentSession.controller.options.urs === 1 ) ? "checked='checked'" : "" ) + ">" +
				OSApp.Language._( "Use Rain Sensor" ) + "</label>";
		}
	}

	if ( typeof OSApp.currentSession.controller.options.rso !== "undefined" ) {
		list += "<label for='o22'><input " + ( OSApp.currentSession.controller.options.urs === 1 || OSApp.currentSession.controller.options.urs === 240 ? "" : "data-wrapper-class='hidden' " ) +
			"data-mini='true' id='o22' type='checkbox' " + ( ( OSApp.currentSession.controller.options.rso === 1 ) ? "checked='checked'" : "" ) + ">" +
			OSApp.Language._( "Normally Open" ) + "</label>";
	}

	if ( typeof OSApp.currentSession.controller.options.sn1o !== "undefined" ) {
		list += "<label for='o51'><input " + ( OSApp.currentSession.controller.options.sn1t === 1 || OSApp.currentSession.controller.options.sn1t === 3 || OSApp.currentSession.controller.options.sn1t === 240 ? "" : "data-wrapper-class='hidden' " ) +
			"data-mini='true' id='o51' type='checkbox' " + ( ( OSApp.currentSession.controller.options.sn1o === 1 ) ? "checked='checked'" : "" ) + ">" +
			OSApp.Language._( "Normally Open" ) + "</label>";
	}

	if ( typeof OSApp.currentSession.controller.options.fpr0 !== "undefined" ) {
		var flowPulseDiv = OSApp.currentSession.controller.options.fpd1 !== undefined && OSApp.currentSession.controller.options.fpd0 !== undefined ?
			( OSApp.currentSession.controller.options.fpd1 * 256 + OSApp.currentSession.controller.options.fpd0 ) : 1;
		var flowPulseRate100 = ( OSApp.currentSession.controller.options.fpr1 * 256 + OSApp.currentSession.controller.options.fpr0 );
		var flowPulseRateDisplay = ( flowPulseRate100 / 100 );
		if ( !flowPulseDiv || flowPulseDiv < 1 ) {
			flowPulseDiv = 1;
		}

		list += "<div class='ui-field-contain" + ( OSApp.currentSession.controller.options.urs === 2 || OSApp.currentSession.controller.options.sn1t === 2 ? "" : " hidden" ) + "'>" +
			"<label for='o41'>" + OSApp.Language._( "Flow Pulse Rate" ) + "</label>" +
			"<table>" +
				"<tr style='width:100%;vertical-align: top;'>" +
					"<td style='width:100%'>" +
						"<div class='ui-input-text controlgroup-textinput ui-btn ui-body-inherit ui-corner-all ui-mini ui-shadow-inset ui-input-has-clear'>" +
							"<input data-role='none' data-mini='true' type='number' pattern='^[-+]?[0-9]*.?[0-9]*$' id='o41' value='" + flowPulseRateDisplay + "'>" +
						"</div>" +
					"</td>" +
					"<td class='tight-select'>" +
						"<select id='o41-units' class='noselect' data-mini='true'>" +
							"<option selected='selected' value='liter'>L/pulse</option>" +
							"<option value='gallon'>Gal/pulse</option>" +
						"</select>" +
					"</td>" +
			"</tr>" +
			"</table></div>";

		list += "<div class='ui-field-contain" + ( OSApp.currentSession.controller.options.urs === 2 || OSApp.currentSession.controller.options.sn1t === 2 ? "" : " hidden" ) + "'>" +
			"<label for='o80'>" + OSApp.Language._( "Flow Pulse Divisor" ) + "</label>" +
			"<input data-mini='true' type='number' pattern='[0-9]*' min='1' step='1' id='o80' value='" + flowPulseDiv + "'>" +
		"</div>";
	}

	if ( typeof OSApp.currentSession.controller.options.sn1on !== "undefined" ) {
		list += "<div class='" + ( OSApp.currentSession.controller.options.sn1t === 1 || OSApp.currentSession.controller.options.sn1t === 3 ? "" : "hidden " ) +
			"ui-field-no-border ui-field-contain duration-field'><label for='o54'>" +
				OSApp.Language._( "Sensor 1 Delayed On Time" ) +
			"</label><button data-mini='true' id='o54' value='" + OSApp.currentSession.controller.options.sn1on + "'>" + OSApp.currentSession.controller.options.sn1on + "m</button></div>";
	}

	if ( typeof OSApp.currentSession.controller.options.sn1of !== "undefined" ) {
		list += "<div class='" + ( OSApp.currentSession.controller.options.sn1t === 1 || OSApp.currentSession.controller.options.sn1t === 3 ? "" : "hidden " ) +
			"ui-field-no-border ui-field-contain duration-field'><label for='o55'>" +
				OSApp.Language._( "Sensor 1 Delayed Off Time" ) +
			"</label><button data-mini='true' id='o55' value='" + OSApp.currentSession.controller.options.sn1of + "'>" + OSApp.currentSession.controller.options.sn1of + "m</button></div>";
	}

	list += "<label id='prgswitch' class='center smaller" + ( OSApp.currentSession.controller.options.urs === 240 ||
		OSApp.currentSession.controller.options.sn1t === 240 || OSApp.currentSession.controller.options.sn2t === 240 ? "" : " hidden" ) + "'>" +
		OSApp.Language._( "When using program switch, a switch is connected to the sensor port to trigger Program 1 every time the switch is pressed for at least 1 second." ) +
	"</label>";

	if ( typeof OSApp.currentSession.controller.options.sn2t !== "undefined" ) {
		list += generateSensorOptions( OSApp.Constants.keyIndex.sn2t, OSApp.currentSession.controller.options.sn2t, 2 );
	}

	if ( typeof OSApp.currentSession.controller.options.sn2o !== "undefined" ) {
		list += "<label for='o53'><input " + ( OSApp.currentSession.controller.options.sn2t === 1 || OSApp.currentSession.controller.options.sn2t === 3 ||
			OSApp.currentSession.controller.options.sn2t === 240 ? "" : "data-wrapper-class='hidden' " ) +
			"data-mini='true' id='o53' type='checkbox' " + ( ( OSApp.currentSession.controller.options.sn2o === 1 ) ? "checked='checked'" : "" ) + ">" +
			OSApp.Language._( "Normally Open" ) + "</label>";
	}

	if ( typeof OSApp.currentSession.controller.options.sn2on !== "undefined" ) {
		list += "<div class='" + ( OSApp.currentSession.controller.options.sn2t === 1 || OSApp.currentSession.controller.options.sn2t === 3 ? "" : "hidden " ) +
			"ui-field-no-border ui-field-contain duration-field'><label for='o56'>" +
				OSApp.Language._( "Sensor 2 Delayed On Time" ) +
			"</label><button data-mini='true' id='o56' value='" + OSApp.currentSession.controller.options.sn2on + "'>" + OSApp.currentSession.controller.options.sn2on + "m</button></div>";
	}

	if ( typeof OSApp.currentSession.controller.options.sn2of !== "undefined" ) {
		list += "<div class='" + ( OSApp.currentSession.controller.options.sn2t === 1 || OSApp.currentSession.controller.options.sn2t === 3 ? "" : "hidden " ) +
			"ui-field-no-border ui-field-contain duration-field'><label for='o57'>" +
				OSApp.Language._( "Sensor 2 Delayed Off Time" ) +
			"</label><button data-mini='true' id='o57' value='" + OSApp.currentSession.controller.options.sn2of + "'>" + OSApp.currentSession.controller.options.sn2of + "m</button></div>";
	}

	if ( typeof OSApp.currentSession.controller.options.sn2t !== "undefined" ) {
		list += "<label id='prgswitch-2' class='center smaller" + ( OSApp.currentSession.controller.options.urs === 240 || OSApp.currentSession.controller.options.sn1t === 240 ||
			OSApp.currentSession.controller.options.sn2t === 240 ? "" : " hidden" ) + "'>" +
			OSApp.Language._( "When using program switch, a switch is connected to the sensor port to trigger Program 2 every time the switch is pressed for at least 1 second." ) +
		"</label>";
	}

	// Open the Integrations section when any integration exists or when native
	// push is available, so the single push-notifications checkbox can live at
	// the bottom of it. The checkbox drives the controller's own push-out, so it
	// is offered whenever the firmware advertises push support (settings.push).
	var nativePushAvail = ( OSApp.currentSession.controller && OSApp.currentSession.controller.settings &&
		typeof OSApp.currentSession.controller.settings.push !== "undefined" );
	if ( typeof OSApp.currentSession.controller.settings.ifkey !== "undefined" || typeof OSApp.currentSession.controller.settings.mqtt !== "undefined" ||
		typeof OSApp.currentSession.controller.settings.otc !== "undefined" || typeof OSApp.currentSession.controller.settings.influxdb !== "undefined" || nativePushAvail ) {
		list += "</fieldset><fieldset data-role='collapsible'" +
			( typeof expandItem === "string" && expandItem === "integrations" ? " data-collapsed='false'" : "" ) + ">" +
			"<legend>" + OSApp.Language._( "Integrations" ) + "</legend>";

		if ( typeof OSApp.currentSession.controller.settings.otc !== "undefined" ) {
			list += "<div class='ui-field-contain'>" +
						"<label for='otc'>" + OSApp.Language._( "OTC" ) +
							"<button style='display:inline-block;' data-helptext='" +
								OSApp.Language._( "OpenThings Cloud (OTC) allows remote access using OTC Token ." ) +
								"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'>" +
							"</button>" +
						"</label>" +
						"<button data-mini='true' id='otc' class=" + (OSApp.currentSession.controller.settings.otc.en ? "'blue'" : "''") + " value='" + OSApp.Utils.htmlEscape( OSApp.Utils.escapeJSON( OSApp.currentSession.controller.settings.otc ) ) + "'>" +
							OSApp.Language._( "Tap to Configure" ) +
						"</button>" +
					"</div>";
		}

		if ( typeof OSApp.currentSession.controller.settings.mqtt !== "undefined" ) {
			list += "<div class='ui-field-contain'>" +
						"<label for='mqtt'>" + OSApp.Language._( "MQTT" ) +
							"<button style='display:inline-block;' data-helptext='" +
								OSApp.Language._( "Send notifications to an MQTT broker and/or receive command message from the broker." ) +
								"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'>" +
							"</button>" +
						"</label>" +
						"<button data-mini='true' id='mqtt' class=" + (OSApp.currentSession.controller.settings.mqtt.en ? "'blue'" : "''") + " value='" + OSApp.Utils.htmlEscape( OSApp.Utils.escapeJSON( OSApp.currentSession.controller.settings.mqtt ) ) + "'>" +
							OSApp.Language._( "Tap to Configure" ) +
						"</button>" +
					"</div>";
		}

		if ( typeof OSApp.currentSession.controller.settings.influxdb !== "undefined" ) {
			list += "<div class='ui-field-contain'>" +
						"<label for='influxdb'>" + OSApp.Language._( "InfluxDB" ) +
							"<button style='display:inline-block;' data-helptext='" +
							OSApp.Language._( "Send data to a InfluxDB database." ) +
								"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'>" +
							"</button>" +
						"</label>" +
						"<button data-mini='true' id='influxdb' value='" + OSApp.Utils.htmlEscape( OSApp.Utils.escapeJSON( OSApp.currentSession.controller.settings.influxdb ) ) + "'>" +
						OSApp.Language._( "Tap to Configure" ) +
						"</button>" +
					"</div>";
		}

		if ( typeof OSApp.currentSession.controller.settings.email !== "undefined" ) {
			list += "<div class='ui-field-contain'>" +
						"<label for='email'>" + OSApp.Language._( "Email Notifications" ) +
							"<button style='display:inline-block;' data-helptext='" +
								OSApp.Language._( "OpenSprinkler can send notifications to a specified email address using a given email and SMTP server." ) +
								"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'>" +
							"</button>" +
						"</label>" +
						"<button data-mini='true' id='email' class=" + (OSApp.currentSession.controller.settings.email.en ? "'blue'" : "''") + " value='" + OSApp.Utils.htmlEscape( OSApp.Utils.escapeJSON( OSApp.currentSession.controller.settings.email ) ) + "'>" +
							OSApp.Language._( "Tap to Configure" ) +
						"</button>" +
					"</div>";
		}

		if ( typeof OSApp.currentSession.controller.settings.ifkey !== "undefined" ) {
			list += "<div class='ui-field-contain'><label for='ifkey'>" + OSApp.Language._( "IFTTT Notifications" ) +
				"<button data-helptext='" +
					OSApp.Language._( "To enable IFTTT, a Webhooks key is required which can be obtained from https://ifttt.com" ) +
					"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
			"</label><input autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false' data-mini='true' type='text' id='ifkey' placeholder='IFTTT webhooks key' value='" + OSApp.currentSession.controller.settings.ifkey + "'>" +
			"</div>";

			let ife2 = OSApp.currentSession.controller.options.ife2;
			let ife3 = OSApp.currentSession.controller.options.ife3;
			let ifev = ( ( typeof ife3 !== "undefined" ) ? ife3 * 65536 : 0 ) +
				( ( typeof ife2 !== "undefined" ) ? ife2 * 256 : 0 ) + OSApp.currentSession.controller.options.ife;
			list += "<div class='ui-field-contain'><label for='o49'>" + OSApp.Language._( "Notification Events" ) +
					"<button data-helptext='" +
						OSApp.Language._( "Select notification events. Applicable to all of MQTT, Email, and IFTTT. <b>NOTE</b>: enabling too many events or notification methods may cause delays, missed responses, or skipped short watering events." ) +
						"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
				"</label><button data-mini='true' id='o49' class=" + (ifev == 0 ?  "''" : "'blue'") + " value='" + ifev + "'>" + OSApp.Language._( "Configure Events" ) + "</button></div>";
		}

		if ( typeof OSApp.currentSession.controller.settings.dname !== "undefined" ) {
			list += "<div class='ui-field-contain'><label for='dname'>" + OSApp.Language._( "Device Name" ) +
				"<button data-helptext='" +
					OSApp.Language._( "Device name is attached to all IFTTT and email notifications to help distinguish multiple devices" ) +
					"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
			"</label><input autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false' data-mini='true' type='text' id='dname' value=\"" + OSApp.currentSession.controller.settings.dname + "\">" +
			"</div>";
		}
	}

	// Push notifications: a single checkbox shown at the bottom of the
	// Integrations section (native push delivered via the forwarder).
	if ( nativePushAvail ) {
		var pushOn = ( typeof OSApp.Analog.isPushEnabled === "function" && OSApp.Analog.isPushEnabled() ) ||
			( OSApp.currentSession.controller && OSApp.currentSession.controller.settings &&
			  OSApp.currentSession.controller.settings.push && OSApp.currentSession.controller.settings.push.en ? true : false );
		// Mirror the indented layout of the "mda" weather checkbox: an empty
		// spacer label fills the left column, the second label (dummy `for`, not
		// the checkbox id, so jQM associates only the wrapping label) holds the
		// control in the indented content column.
		list += "<div class='ui-field-contain'><label for='pushEnSpacer'></label>" +
				"<label for='pushEnSpacer' id='pushEnLabel'>" +
					"<button data-helptext='" +
						OSApp.Language._( "Deliver notifications to this device as push, even when the app is closed. The controller sends events to the push service itself; this requires the controller to have internet access." ) +
						"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
					"<input data-mini='true' id='push-en' type='checkbox'" + ( pushOn ? " checked='checked'" : "" ) + ">" + OSApp.Language._( "Push notifications" ) +
				"</label></div>";

		if ( OSApp.Push && typeof OSApp.Push.getBaseUrl === "function" ) {
			var pushEndpoint = OSApp.Push.getBaseUrl();
			list += "<div class='ui-field-contain'><label for='push-endpoint'>" + OSApp.Language._( "Push Service URL" ) +
					"<button data-helptext='" +
						OSApp.Language._( "Optional. URL of the OpenSprinkler push forwarder used to deliver notifications when the app is closed. Leave empty to disable server push." ) +
						"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
				"</label>" +
				"<input autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false' data-mini='true' type='url' id='push-endpoint' placeholder='https://…/wp-json/ospf/v1' value='" + OSApp.Utils.htmlEscape( pushEndpoint ) + "'>" +
				"</div>";
		}
	}

	list += "</fieldset><fieldset class='full-width-slider' data-role='collapsible'" +
		( typeof expandItem === "string" && expandItem === "lcd" ? " data-collapsed='false'" : "" ) + ">" +
		"<legend>" + OSApp.Language._( "LCD Screen" ) + "</legend>";

	if ( typeof OSApp.currentSession.controller.options.con !== "undefined" ) {
		list += "<div class='ui-field-contain'><label for='o27'>" + OSApp.Language._( "Contrast" ) + "</label>" +
			"<input type='range' id='o27' min='0' max='255' step='10' data-highlight='true' value='" + ( OSApp.currentSession.controller.options.con ) + "'></div>";
	}

	if ( typeof OSApp.currentSession.controller.options.lit !== "undefined" ) {
		list += "<div class='ui-field-contain'><label for='o28'>" + OSApp.Language._( "Brightness" ) + "</label>" +
			"<input type='range' id='o28' min='0' max='255' step='10' data-highlight='true' value='" + ( OSApp.currentSession.controller.options.lit ) + "'></div>";
	}

	if ( typeof OSApp.currentSession.controller.options.dim !== "undefined" ) {
		list += "<div class='ui-field-contain'><label for='o29'>" + OSApp.Language._( "Idle Brightness" ) + "</label>" +
		"<input type='range' id='o29' min='0' max='255' step='10' data-highlight='true' value='" + ( OSApp.currentSession.controller.options.dim ) + "'></div>";
	}

	list += "</fieldset><fieldset data-role='collapsible' data-theme='b'" +
		( typeof expandItem === "string" && expandItem === "advanced" ? " data-collapsed='false'" : "" ) + ">" +
		"<legend>" + OSApp.Language._( "Advanced" ) + "</legend>";

	if ( typeof OSApp.currentSession.controller.options.hp0 !== "undefined" ) {
		list += "<div class='ui-field-contain'><label for='o12'>" + OSApp.Language._( "HTTP Port (restart required)" ) + "</label>" +
			"<input data-mini='true' type='number' pattern='[0-9]*' id='o12' value='" + ( OSApp.currentSession.controller.options.hp1 * 256 + OSApp.currentSession.controller.options.hp0 ) + "'>" +
			"</div>";
	}

	if ( typeof OSApp.currentSession.controller.options.devid !== "undefined" ) {
		list += "<div class='ui-field-contain'><label for='o26'>" + OSApp.Language._( "Device ID (restart required)" ) +
			"<button data-helptext='" +
				OSApp.Language._( "Device ID modifies the last byte of the MAC address." ) +
			"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button></label>" +
			"<input data-mini='true' type='number' pattern='[0-9]*' max='255' id='o26' value='" + OSApp.currentSession.controller.options.devid + "'></div>";
	}

	if ( typeof OSApp.currentSession.controller.options.rlp !== "undefined" ) {
		list += "<div class='ui-field-contain duration-field'>" +
			"<label for='o30'>" + OSApp.Language._( "Relay Pulse" ) +
				"<button data-helptext='" +
					OSApp.Language._( "Relay pulsing is used for special situations where rapid pulsing is needed in the output with a range from 1 to 2000 milliseconds. A zero value disables the pulsing option." ) +
					"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
			"</label><button data-mini='true' id='o30' value='" + OSApp.currentSession.controller.options.rlp + "'>" + OSApp.currentSession.controller.options.rlp + "ms</button></div>";
	} else if ( typeof OSApp.currentSession.controller.options.bst !== "undefined" ) {
		list += "<div class='ui-field-contain duration-field'>" +
			"<label for='o30'>" + OSApp.Language._( "Boost Time" ) +
				"<button data-helptext='" +
					OSApp.Language._( "Boost time changes how long the boost converter is activated with a range from 0 to 1000 milliseconds." ) +
					"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
			"</label><button data-mini='true' id='o30' value='" + OSApp.currentSession.controller.options.bst + "'>" + OSApp.currentSession.controller.options.bst + "ms</button></div>";
	}

	if ( typeof OSApp.currentSession.controller.options.tpdv !== "undefined" && typeof OSApp.currentSession.controller.settings.apdv !== "undefined" && OSApp.currentSession.controller.settings.apdv > 0) {
		list += "<div class='ui-field-contain'><label for='tpdv'>" + OSApp.Language._( "Target PD Voltage" ) +
			"<button data-helptext='" +
				OSApp.Language._( "The holding current of your solenoid multiplied by its coil resistance (e.g. 0.25A×30Ω=7.5V). Set to 0 to use system default." ) +
			"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
			( typeof OSApp.currentSession.controller.settings.apdv !== "undefined" ?
				"<br><span class='nobr'>(" + OSApp.Language._( "Actual" ) + ": " + ( OSApp.currentSession.controller.settings.apdv / 10 ).toFixed(1) + " V)</span>" :
				"" ) +
			"</label>" +
			"<input type='range' id='tpdv' min='0' max='21' step='0.1' data-highlight='true' value='" + ( OSApp.currentSession.controller.options.tpdv / 10 ) + "'></div>";
		}

	if ( typeof OSApp.currentSession.controller.options.imin !== "undefined" ) {
		list += "<div class='ui-field-contain'><label for='imin'>" + OSApp.Language._( "Undercurrent Threshold" ) +
			"<button data-helptext='" +
				OSApp.Language._( "If the current draw (mA) falls below this threshold when a station finishes running, a low-current fault notification is triggered. The recommended value is 100. Set to 0 to disable this feature." ) +
			"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button></label>" +
			"<input type='range' id='imin' min='0' max='1000' step='10' data-highlight='true' value='" + ( OSApp.currentSession.controller.options.imin ) + "'></div>";
	}

	if ( typeof OSApp.currentSession.controller.options.imax !== "undefined" ) {
		list += "<div class='ui-field-contain'><label for='imax'>" + OSApp.Language._( "Overcurrent Limit" ) +
			"<button data-helptext='" +
				OSApp.Language._( "If the current draw (mA) exceeds this threshold when stations are running, an overcurrent fault notification is triggered. Set to 0 to use the system default. Set to maximum (2550) to disable this feature." ) +
			"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button></label>" +
			"<input type='range' id='imax' min='0' max='2550' step='50' data-highlight='true' value='" + ( OSApp.currentSession.controller.options.imax ) + "'></div>";
	}

	if ( typeof OSApp.currentSession.controller.options.laton !== "undefined" ) {
		list += "<div class='ui-field-contain'><label for='laton'>" + OSApp.Language._( "Latch On Voltage" ) +
			"<button data-helptext='" +
				OSApp.Language._( "Maximum is 24V. Set to 0 for default." ) +
			"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button></label>" +
			"<input type='range' id='laton' min='0' max='24' step='1' data-highlight='true' value='" + ( OSApp.currentSession.controller.options.laton ) + "'></div>";
	}

	if ( typeof OSApp.currentSession.controller.options.latof !== "undefined" ) {
		list += "<div class='ui-field-contain'><label for='latof'>" + OSApp.Language._( "Latch Off Voltage" ) +
			"<button data-helptext='" +
				OSApp.Language._( "Maximum is 24V. Set to 0 for default." ) +
			"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button></label>" +
			"<input type='range' id='latof' min='0' max='24' step='1' data-highlight='true' value='" + ( OSApp.currentSession.controller.options.latof ) + "'></div>";
	}

	if ( typeof OSApp.currentSession.controller.options.ntp !== "undefined" ) {
		var ntpIP = [ OSApp.currentSession.controller.options.ntp1, OSApp.currentSession.controller.options.ntp2, OSApp.currentSession.controller.options.ntp3, OSApp.currentSession.controller.options.ntp4 ].join( "." );
		list += "<div class='" + ( ( OSApp.currentSession.controller.options.ntp === 1 ) ? "" : "hidden " ) + "ui-field-contain duration-field'><label for='ntp_addr'>" +
			OSApp.Language._( "NTP IP Address" ) + "</label><button data-mini='true' id='ntp_addr' value='" + ntpIP + "'>" + ntpIP + "</button></div>";
	}

	if ( typeof OSApp.currentSession.controller.options.dhcp !== "undefined" ) {
		var ip = [ OSApp.currentSession.controller.options.ip1, OSApp.currentSession.controller.options.ip2, OSApp.currentSession.controller.options.ip3, OSApp.currentSession.controller.options.ip4 ].join( "." ),
			gw = [ OSApp.currentSession.controller.options.gw1, OSApp.currentSession.controller.options.gw2, OSApp.currentSession.controller.options.gw3, OSApp.currentSession.controller.options.gw4 ].join( "." );

		list += "<div class='" + ( ( OSApp.currentSession.controller.options.dhcp === 1 ) ? "hidden " : "" ) + "ui-field-contain duration-field'><label for='ip_addr'>" +
			OSApp.Language._( "IP Address" ) + "</label><button data-mini='true' id='ip_addr' value='" + ip + "'>" + ip + "</button></div>";
		list += "<div class='" + ( ( OSApp.currentSession.controller.options.dhcp === 1 ) ? "hidden " : "" ) + "ui-field-contain duration-field'><label for='gateway'>" +
			OSApp.Language._( "Gateway Address" ) + "</label><button data-mini='true' id='gateway' value='" + gw + "'>" + gw + "</button></div>";

		if ( typeof OSApp.currentSession.controller.options.subn1 !== "undefined" ) {
			var subnet = [ OSApp.currentSession.controller.options.subn1, OSApp.currentSession.controller.options.subn2, OSApp.currentSession.controller.options.subn3, OSApp.currentSession.controller.options.subn4 ].join( "." );
			list += "<div class='" + ( ( OSApp.currentSession.controller.options.dhcp === 1 ) ? "hidden " : "" ) + "ui-field-contain duration-field'><label for='subnet'>" +
				OSApp.Language._( "Subnet Mask" ) + "</label><button data-mini='true' id='subnet' value='" + subnet + "'>" + subnet + "</button></div>";
		}

		if ( typeof OSApp.currentSession.controller.options.dns1 !== "undefined" ) {
			var dns = [ OSApp.currentSession.controller.options.dns1, OSApp.currentSession.controller.options.dns2, OSApp.currentSession.controller.options.dns3, OSApp.currentSession.controller.options.dns4 ].join( "." );
			list += "<div class='" + ( ( OSApp.currentSession.controller.options.dhcp === 1 ) ? "hidden " : "" ) + "ui-field-contain duration-field'><label for='dns'>" +
				OSApp.Language._( "DNS Address" ) + "</label><button data-mini='true' id='dns' value='" + dns + "'>" + dns + "</button></div>";
		}

		list += "<label for='o3'><input data-mini='true' id='o3' type='checkbox' " + ( ( OSApp.currentSession.controller.options.dhcp === 1 ) ? "checked='checked'" : "" ) + ">" +
			OSApp.Language._( "Use DHCP (restart required)" ) + "</label>";
	}

	if ( typeof OSApp.currentSession.controller.options.ntp !== "undefined" ) {
		list += "<label for='o2'><input data-mini='true' id='o2' type='checkbox' " + ( ( OSApp.currentSession.controller.options.ntp === 1 ) ? "checked='checked'" : "" ) + ">" +
			OSApp.Language._( "NTP Sync" ) + "</label>";
	}

	if ( typeof OSApp.currentSession.controller.options.ar !== "undefined" ) {
		list += "<label for='o14'><input data-mini='true' id='o14' type='checkbox' " + ( ( OSApp.currentSession.controller.options.ar === 1 ) ? "checked='checked'" : "" ) + ">" +
			OSApp.Language._( "Auto Reconnect" ) + "</label>";
	}

	if ( typeof OSApp.currentSession.controller.options.ipas !== "undefined" ) {
		list += "<label for='o25'><input data-mini='true' id='o25' type='checkbox' " + ( ( OSApp.currentSession.controller.options.ipas === 1 ) ? "checked='checked'" : "" ) + ">" +
			OSApp.Language._( "Ignore Password" ) + "</label>";
	}

	if ( typeof OSApp.currentSession.controller.options.sar !== "undefined" ) {
		list += "<label for='o48'><input data-mini='true' id='o48' type='checkbox' " + ( ( OSApp.currentSession.controller.options.sar === 1 ) ? "checked='checked'" : "" ) + ">" +
			OSApp.Language._( "Special Station Auto-Refresh" ) + "</label>";
	}

	list += "</fieldset><fieldset data-role='collapsible' data-theme='b'" +
		( typeof expandItem === "string" && expandItem === "reset" ? " data-collapsed='false'" : "" ) + ">" +
		"<legend>" + OSApp.Language._( "Reset" ) + "</legend>";

	list += "<button data-mini='true' class='center-div reset-log'>" + OSApp.Language._( "Clear Log Data" ) + "</button>";
	list += "<button data-mini='true' class='center-div reset-options'>" + OSApp.Language._( "Reset All Options" ) + "</button>";
	list += "<button data-mini='true' class='center-div reset-programs'>" + OSApp.Language._( "Delete All Programs" ) + "</button>";
	list += "<button data-mini='true' class='center-div reset-stations'>" + OSApp.Language._( "Reset Station Attributes" ) + "</button>";

	if ( typeof OSApp.currentSession.controller.options.wimod !== "undefined" ) {
		list += "<hr class='divider'><button data-mini='true' class='center-div reset-wireless'>" + OSApp.Language._( "Reset Wireless Settings" ) + "</button>";
	}

	list += "</fieldset>";

	// Insert options and remove unused groups
	page.find( "#os-options-list" )
		.html( list )
		.one( "change input", ":not(.noselect)", function() {
			header.eq( 2 ).prop( "disabled", false );
			page.find( ".submit" ).addClass( "hasChanges" );
		} )
		.find( "fieldset" ).each( function() {
			var group = $( this );

			if ( group.children().length === 1 ) {
				group.remove();
			}
		} );

	page.find( ".edit-loc" ).on( "click", function( e ) {
		e.stopImmediatePropagation();

		var popup = $( "<div data-role='popup' data-theme='a' id='locEntry'>" +
			"<div data-role='header' data-theme='b'>" +
				"<h1>" + OSApp.Language._( "Enter GPS Coordinates" ) + "</h1>" +
			"</div>" +
			"<div class='ui-content'>" +
				"<label id='loc-warning'></label>" +
				"<input class='loc-entry' type='text' id='loc-entry' data-mini='true' maxlength='64' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
				" placeholder='" + OSApp.Language._( "Enter GPS Coordinates" ) +
				"' value='" + ( OSApp.currentSession.controller.settings.loc.trim() === "''" ? OSApp.Language._( "Not specified" ) : OSApp.currentSession.controller.settings.loc ) + "' required />" +
				"<button class='locSubmit' data-theme='b'>" + OSApp.Language._( "Submit" ) + "</button>" +
			"</div>" +
		"</div>" );

		popup.find( ".locSubmit" ).on( "click", function() {
			var input = popup.find( "#loc-entry" ).val();
			var gpsre = /^[-+]?([1-8]?\d(\.\d+)?|90(\.0+)?),\s*[-+]?(180(\.0+)?|((1[0-7]\d)|([1-9]?\d))(\.\d+)?)$/;
			if ( gpsre.test( input ) ) {
				page.find( "#loc" ).val( input ).removeClass( "green" ).find( "span" ).text( input );
				page.find( "#o1" ).selectmenu( "disable" );
				header.eq( 2 ).prop( "disabled", false );
				page.find( ".submit" ).addClass( "hasChanges" );
				popup.popup( "close" );
			} else {
				$( "#loc-warning" ).text( OSApp.Language._( "Invalid GPS coordinates, try again" ) );
			}
		} );

		OSApp.UIDom.openPopup( popup, { positionTo: "window" } );
	} );

	page.find( ".clear-loc" ).on( "click", function( e ) {
		e.stopImmediatePropagation();

		OSApp.UIDom.areYouSure( OSApp.Language._( "Are you sure you want to clear the current location?" ), "", function() {
			page.find( "#loc" ).val( "''" ).removeClass( "green" ).find( "span" ).text( OSApp.Language._( "Not specified" ) );
			page.find( "#o1" ).selectmenu( "enable" );
			header.eq( 2 ).prop( "disabled", false );
			page.find( ".submit" ).addClass( "hasChanges" );
		} );
	} );

        page.find( "#showDisabled" ).on( "change", function() {
                OSApp.Storage.set( { showDisabled: this.checked } );
                if ( OSApp.DeviceConfig && OSApp.DeviceConfig.saveSetting ) {
                        OSApp.DeviceConfig.saveSetting( "showDisabled", this.checked ? 1 : 0 );
                }
                return false;
        } );

        page.find( "#showStationNum" ).on( "change", function() {
                OSApp.Storage.set( { showStationNum: this.checked } );
                return false;
        } );

        page.find( "#isMetric" ).on( "change", function() {
                OSApp.currentDevice.isMetric = this.checked;
                OSApp.Storage.set( { isMetric: this.checked } );
                OSApp.Language.updateUIElements();
                return false;
        } );

        page.find( "#is24Hour" ).on( "change", function() {
                OSApp.uiState.is24Hour = this.checked;
                OSApp.Storage.set( { is24Hour: this.checked } );
                if ( OSApp.DeviceConfig && OSApp.DeviceConfig.saveSetting ) {
                        OSApp.DeviceConfig.saveSetting( "is24Hour", this.checked );
                }
        } );

        page.find( "#groupView" ).on( "change", function() {
                OSApp.uiState.groupView = this.checked;
                OSApp.Storage.set( { groupView: this.checked } );
                return false;
        } );

        page.find( "#sortByStationName" ).on( "change", function() {
                OSApp.uiState.sortByStationName = this.checked;
                OSApp.Storage.set( { sortByStationName: this.checked } );
                return false;
        } );

	page.find( "#loc" ).on( "click", function() {
		var loc = $( this );

		loc.prop( "disabled", true );
		OSApp.Options.overlayMap( function( selected, station ) {
			if ( selected === false ) {
				if ( loc.val() === "" ) {
					loc.removeClass( "green" );
					page.find( "#o1" ).selectmenu( "enable" );
				}
			} else {
				page.find( "#o1" ).selectmenu( "disable" );

				if ( typeof selected === "string" ) {
					loc.val( selected ).find( "span" ).text( selected );
				} else {
					selected[ 0 ] = parseFloat( selected[ 0 ] ).toFixed( 5 );
					selected[ 1 ] = parseFloat( selected[ 1 ] ).toFixed( 5 );
					if ( typeof station === "string" ) {
						OSApp.Weather.validateWULocation( station, function( isValid ) {
							if ( isValid ) {
								loc.addClass( "green" );
							} else if ( !isValid ) {
								loc.removeClass( "green" );
							}
						} );
					}

					// Update the PWS location (either with the PWS station or reset to undefined)
					var wtoButton = page.find( "#wto" );

					// The value will be undefined if running an older HW version without an SD card.
					if ( wtoButton && wtoButton.val() !== undefined ) {
						wtoButton.val( OSApp.Utils.escapeJSON( $.extend( {}, OSApp.Utils.unescapeJSON( wtoButton.val() ), { pws: station || "" } ) ) );
					}

					loc.val( selected );
					OSApp.Options.coordsToLocation( selected[ 0 ], selected[ 1 ], function( result ) {
						loc.find( "span" ).text( result );
					} );
				}
				header.eq( 2 ).prop( "disabled", false );
				page.find( ".submit" ).addClass( "hasChanges" );
			}
			loc.prop( "disabled", false );
		} );
	} );

	page.find( "#wto" ).on( "click", function() {
		var self = this,
			options,
			retainOptions,
			method = parseInt( page.find( "#o31" ).val() ),
			finish = function() {
				self.value = OSApp.Utils.escapeJSON( $.extend( {}, OSApp.Utils.unescapeJSON( self.value ), retainOptions ) );
				header.eq( 2 ).prop( "disabled", false );
				page.find( ".submit" ).addClass( "hasChanges" );
			};

		try {
			options = OSApp.Utils.unescapeJSON( this.value );
		} catch {
			options = {};
		}
		retainOptions = { pws: options.pws, key: options.key, provider: options.provider, mda: options.mda, cali: options.cali, rainAmt: options.rainAmt, rainDays: options.rainDays, minTemp: options.minTemp };

		if ( method === 1 ) {
			OSApp.Weather.showZimmermanAdjustmentOptions( this, finish );
		} else if ( method === 2 ) {
			OSApp.Weather.showAutoRainDelayAdjustmentOptions( this, finish );
		} else if ( method === 3 ) {
			OSApp.Weather.showEToAdjustmentOptions( this, finish );
		} else if ( method === 4 ) {
			OSApp.Weather.showMonthlyAdjustmentOptions( this, finish );
		}
	} );

	page.find( "#weatherRestriction" ).on( "click", function() {
		if ( !OSApp.Supported.restrictions() ){
			return;
		}
		var self = this,
			wtoValue,
			options;
		try {
			wtoValue = OSApp.Utils.unescapeJSON( self.value );
		} catch {
			wtoValue = {};
		}
		options = $.extend( {}, {
			cali: false,
			rainDays: 0,
			rainAmt: 0,
			minTemp: -40
		}, OSApp.currentSession.controller.settings.wto,
			wtoValue );

		var rainUnit = " in";
		var tempUnit = " \u00B0F";
		if ( OSApp.currentDevice.isMetric ) {
			rainUnit = " mm";
			tempUnit = " \u00B0C";

			options.rainAmt = Math.round( options.rainAmt * 25.4 * 10 ) / 10;
			options.minTemp = Math.round( ( ( options.minTemp - 32 ) * 5 / 9 ) * 10 ) / 10;
		}

		var popup = $( "<div data-role='popup' data-theme='a' id='adjustmentOptions'>" +
				"<div data-role='header' data-theme='b'>" +
					"<h1>" + OSApp.Language._( "Weather Restriction Options" ) + "</h1>" +
				"</div>" +
				"<div class='ui-content'>" +
					"<div class='ui-body'>" +
						"<label class='center' style='font-weight: bold;'>" + OSApp.Language._( "Rain Restriction" )+ "</label>" +
						"<label class='center'>" + OSApp.Language._( "Disallow watering if:" ) + "</label>" +
						"<div class='input_with_buttons'>" +
							"<button id='decr1' class='decr ui-btn ui-btn-icon-notext ui-icon-carat-l btn-no-border'></button>" +
							"<input id='rainAmt' type='text' value='" + options.rainAmt + rainUnit + "'>" +
							"<button id='incr1' class='incr ui-btn ui-btn-icon-notext ui-icon-carat-r btn-no-border'></button>" +
						"</div>" +
						"<label class='center'>" + OSApp.Language._( "of rain is forecasted in the next:" ) + "</label>" +
						"<div class='input_with_buttons'>" +
							"<button id='decr2' class='decr ui-btn ui-btn-icon-notext ui-icon-carat-l btn-no-border'></button>" +
							"<input id='rainDays' type='text' value='" + options.rainDays + " days'>" +
							"<button id='incr2' class='incr ui-btn ui-btn-icon-notext ui-icon-carat-r btn-no-border'></button>" +
							"<p class='pad-top rain-desc center smaller'>" + OSApp.Language._("Set either to 0 to disable.") +
						"</div><hr>" +
						"<label class='center' style='font-weight: bold;'>" + OSApp.Language._( "Temperature Restriction" )+ "</label>" +
						"<label class='center' style='white-space: pre-wrap;'>" + OSApp.Language._("Disallow watering if the current\ntemperature is below:") + "</label>" +
						"<div class='input_with_buttons'>" +
							"<button id='decr3' class='decr ui-btn ui-btn-icon-notext ui-icon-carat-l btn-no-border'></button>" +
							"<input id='minTemp' type='text' value='" + options.minTemp + tempUnit + "'>" +
							"<button id='incr3' class='incr ui-btn ui-btn-icon-notext ui-icon-carat-r btn-no-border'></button>" +
							"<p class='pad-top rain-desc center smaller'>" + OSApp.Language._("Set to -40 (either \u00B0F or \u00B0C) to disable.") +
						"</div><hr>" +
						"<label for='cali'>" + OSApp.Language._( "Enable California Restriction" ) + "</label>" +
						"<input class='restriction-input' data-mini='true' data-inconpos='right' id='cali' type='checkbox' " +
						( ( options.cali ) ? "checked='checked'" : "" ) + ">" +
					"</div>" +
					"<button class='submit' data-theme='b'>" + OSApp.Language._( "Submit" ) + "</button>" +
				"</div>" +
			"</div>" );

		OSApp.UIDom.holdButton( popup.find( "#incr1" ), function() {
			const input = popup.find( "#rainAmt" );
			const value = parseFloat( input.val().match( /[0-9.]+/g )[0] ) + 0.1;
			if ( value > 100 ) return;
			input.val( Math.round( value * 100 ) / 100 + rainUnit);
			return false;
		} );
		OSApp.UIDom.holdButton( popup.find( "#decr1" ), function() {
			const input = popup.find( "#rainAmt" );
			const value = parseFloat( input.val().match( /[0-9.]+/g )[0] ) - 0.1;
			if ( value < 0 ) return;
			input.val( Math.round( value * 100 ) / 100 + rainUnit);
			return false;
		} );

		OSApp.UIDom.holdButton( popup.find( "#incr2" ), function() {
			const input = popup.find( "#rainDays" );
			const value = parseInt( input.val().match( /\d+/g )[0] ) + 1;
			if ( value > 10 ) return;
			input.val( value + " days");
			return false;
		} );
		OSApp.UIDom.holdButton( popup.find( "#decr2" ), function() {
			const input = popup.find( "#rainDays" );
			const value = parseInt( input.val().match( /\d+/g )[0] ) - 1;
			if ( value < 0 ) return;
			input.val( value + " days");
			return false;
		} );

		OSApp.UIDom.holdButton( popup.find( "#incr3" ), function() {
			const input = popup.find( "#minTemp" );
			const value = parseInt( input.val().match( /^-?\d+/g )[0] ) + 1;
			if ( value > 100 ) return;
			input.val( value + tempUnit);
			return false;
		} );

		OSApp.UIDom.holdButton( popup.find( "#decr3" ), function() {
			const input = popup.find( "#minTemp" );
			const value = parseInt( input.val().match( /^-?\d+/g )[0] ) - 1;
			if ( value < -100 ) return;
			input.val( value + tempUnit);
			return false;
		} );

		var old;
		popup.find( "input[type='text']" ).on( "focus", function() {
			old = this.value;
			this.value = "";
		} ).on( "blur", function() {
			if ( this.value === "" ) {
				this.value = old;
			}
		} );

		popup.find( ".submit" ).on( "click", function() {
			options.cali = ( popup.find( "#cali" ).prop( "checked" ) ? 1 : 0 );
			options.rainAmt = parseFloat(popup.find( "#rainAmt" ).val().match( /[0-9.]+/g )[0]);
			options.rainDays = parseInt(popup.find( "#rainDays" ).val().match( /\d+/g )[0]);
			options.minTemp = parseInt(popup.find( "#minTemp" ).val().match( /^-?\d+/g )[0]);


			// Do metric conversions
			if ( OSApp.currentDevice.isMetric ) {
				options.rainAmt = Math.round( options.rainAmt / 25.4 * 100 ) / 100;
				options.minTemp = Math.round( ( options.minTemp * 9 / 5 + 32 ) * 100 ) / 100;
			}

			// Change wto based on new values
			const wto = OSApp.Utils.unescapeJSON(page.find( "#wto" ).val());
			page.find( "#wto" ).prop( "value", OSApp.Utils.escapeJSON( options ));

			popup.popup( "close" );

			if ( OSApp.Utils.escapeJSON(options) === OSApp.Utils.escapeJSON(wto) ) {
				return;
			} else {
				self.value = OSApp.Utils.escapeJSON( options );
				header.eq( 2 ).prop( "disabled", false );
				page.find( ".submit" ).addClass( "hasChanges" );
			}

			// Adjust blue if restrictions are now active
			if (options.cali || (options.rainDays > 0 && options.rainAmt > 0) || options.minTemp !== -40) {
				page.find("#weatherRestriction").addClass("blue");
			} else {
				page.find("#weatherRestriction").removeClass("blue");
			}
		} );

		OSApp.UIDom.openPopup( popup );

	} );

	page.find( ".reset-log" ).on( "click", OSApp.Logs.clearLogs );

	page.find( ".reset-programs" ).on( "click", OSApp.UIDom.clearPrograms );

	page.find( ".reset-options" ).on( "click", function() {
		OSApp.UIDom.resetAllOptions( function() {
			$.mobile.document.one( "pageshow", function() {
				OSApp.Errors.showError( OSApp.Language._( "Settings have been saved" ) );
			} );
			OSApp.UIDom.goBack();
		} );
	} );

	page.find( ".reset-stations" ).on( "click", function() {
		var cs = "", i;

		if ( OSApp.Supported.groups() ) {
			for ( i = 0; i < OSApp.currentSession.controller.stations.snames.length; i++ ) {
				cs += "g" + i + "=0&";
			}
		}

		if ( typeof OSApp.currentSession.controller.options.mas !== "undefined" ) {
			for ( i = 0; i < OSApp.currentSession.controller.settings.nbrd; i++ ) {
				cs += "m" + i + "=255&";
			}
		}

		if ( typeof OSApp.currentSession.controller.options.mas2 !== "undefined" ) {
			for ( i = 0; i < OSApp.currentSession.controller.settings.nbrd; i++ ) {
				cs += "n" + i + "=0&";
			}
		}

		if ( typeof OSApp.currentSession.controller.stations.ignore_rain === "object" ) {
			for ( i = 0; i < OSApp.currentSession.controller.settings.nbrd; i++ ) {
				cs += "i" + i + "=0&";
			}
		}

		if ( typeof OSApp.currentSession.controller.stations.ignore_sn1 === "object" ) {
			for ( i = 0; i < OSApp.currentSession.controller.settings.nbrd; i++ ) {
				cs += "j" + i + "=0&";
			}
		}

		if ( typeof OSApp.currentSession.controller.stations.ignore_sn2 === "object" ) {
			for ( i = 0; i < OSApp.currentSession.controller.settings.nbrd; i++ ) {
				cs += "k" + i + "=0&";
			}
		}

		if ( typeof OSApp.currentSession.controller.stations.act_relay === "object" ) {
			for ( i = 0; i < OSApp.currentSession.controller.settings.nbrd; i++ ) {
				cs += "a" + i + "=0&";
			}
		}

		if ( typeof OSApp.currentSession.controller.stations.stn_dis === "object" ) {
			for ( i = 0; i < OSApp.currentSession.controller.settings.nbrd; i++ ) {
				cs += "d" + i + "=0&";
			}
		}

		if ( typeof OSApp.currentSession.controller.stations.stn_seq === "object" ) {
			for ( i = 0; i < OSApp.currentSession.controller.settings.nbrd; i++ ) {
				cs += "q" + i + "=255&";
			}
		}

		if ( typeof OSApp.currentSession.controller.stations.stn_spe === "object" ) {
			for ( i = 0; i < OSApp.currentSession.controller.settings.nbrd; i++ ) {
				cs += "p" + i + "=0&";
			}
		}

		OSApp.UIDom.areYouSure( OSApp.Language._( "Are you sure you want to reset station attributes?" ), OSApp.Language._( "This will reset all station attributes" ), function() {
			$.mobile.loading( "show" );
			OSApp.Storage.get( [ "sites", "current_site" ], function( data ) {
				var sites = OSApp.Sites.parseSites( data.sites );

				sites[ data.current_site ].notes = {};
				sites[ data.current_site ].images = {};
				sites[ data.current_site ].lastRunTime = {};

				OSApp.Storage.set( { "sites": JSON.stringify( sites ) }, () => OSApp.Network.cloudSaveSites() );
			} );
			OSApp.Firmware.sendToOS( "/cs?pw=&" + cs ).done( function() {
				OSApp.Errors.showError( OSApp.Language._( "Stations have been updated" ) );
				OSApp.Sites.updateController();
			} );
		} );
	} );

	page.find( ".reset-wireless" ).on( "click", function() {
		OSApp.UIDom.areYouSure( OSApp.Language._( "Are you sure you want to reset the wireless settings?" ),
			OSApp.Language._( "This will delete the stored SSID/password for your wireless network and return the device to access point mode" ), function() {
			OSApp.Firmware.sendToOS( "/cv?pw=&ap=1" ).done( function() {
				$.mobile.document.one( "pageshow", function() {
					OSApp.Errors.showError( OSApp.Language._( "Wireless settings have been reset. Please follow the OpenSprinkler user manual on restoring connectivity." ) );
				} );
				OSApp.UIDom.goBack();
			} );
		} );
	} );

	page.find( "#o3" ).on( "change", function() {
		var button = $( this ),
			checked = button.is( ":checked" ),
			manualInputs = page.find( "#ip_addr,#gateway,#dns,#subnet" ).parents( ".ui-field-contain" );

		if ( checked ) {
			manualInputs.addClass( "hidden" );
		} else {
			manualInputs.removeClass( "hidden" );
		}
	} );

	page.find( ".sensor-options input[type='radio']" ).on( "change", function() {
		var currentValue = this.value;
		var index = parseInt( this.id.match( /o(\d+)/ )[ 1 ], 10 );

		if ( currentValue === "2" ) {
			page.find( "#o41" ).parents( ".ui-field-contain" ).removeClass( "hidden" );
			page.find( "#o80" ).parents( ".ui-field-contain" ).removeClass( "hidden" );
		} else if ( index === 21 || index === 50 ) {
			page.find( "#o41" ).parents( ".ui-field-contain" ).addClass( "hidden" );
			page.find( "#o80" ).parents( ".ui-field-contain" ).addClass( "hidden" );
		}

		if ( currentValue === "1" || currentValue === "3" || currentValue === "240" ) {
			page.find( "#o" + ( index + 1 ) ).parent().removeClass( "hidden" );
		} else {
			page.find( "#o" + ( index + 1 ) ).parent().addClass( "hidden" );
		}

		if (
			$( "input[name='o21'][type='radio']:checked" ).val() === "240" ||
			$( "input[name='o50'][type='radio']:checked" ).val() === "240"
		) {
			page.find( "#prgswitch" ).removeClass( "hidden" );
		} else {
			page.find( "#prgswitch" ).addClass( "hidden" );
		}

		if ( $( "input[name='o52'][type='radio']:checked" ).val() === "240" ) {
			page.find( "#prgswitch-2" ).removeClass( "hidden" );
		} else {
			page.find( "#prgswitch-2" ).addClass( "hidden" );
		}

		if ( currentValue === "1" || currentValue === "3" ) {
			page.find( "#o" + ( index + 4 ) + ",#o" + ( index + 5 ) ).parent().removeClass( "hidden" );
		} else {
			page.find( "#o" + ( index + 4 ) + ",#o" + ( index + 5 ) ).parent().addClass( "hidden" );
		}
	} );

	page.find( "#o21" ).on( "change", function() {
		page.find( "#o22" ).parent().toggleClass( "hidden", $( this ).is( ":checked" ) );
	} );

	// Install/update the web UI copy on the controller (/ul) and follow the progress.
	page.find( "#ui-local-install" ).on( "click", function() {
		var status = page.find( "#ui-local-status" ),
			btn = $( this ),
			poll = function() {
				OSApp.Firmware.sendToOS( "/ul?pw=" ).done( function( j ) {
					var txt = j.installed || OSApp.Language._( "not installed" );
					if ( j.state > 0 && j.state < 4 ) {
						txt += " \u2013 " + ( j.msg || "" ) + " " + j.progress + "%";
						setTimeout( poll, 2000 );
					} else {
						if ( j.state === 5 || j.state === 4 ) {
							txt += " \u2013 " + ( j.msg || "" );
						}
						btn.prop( "disabled", false );
					}
					status.text( txt );
				} ).fail( function() {
					btn.prop( "disabled", false );
				} );
			};

		btn.prop( "disabled", true );
		OSApp.Firmware.sendToOS( "/ul?pw=&install=1" ).done( poll ).fail( function() {
			btn.prop( "disabled", false );
		} );
		return false;
	} );

	page.find( "#verify-api" ).on( "click", function() {
		var key = page.find( "#wtkey" ),
			button = $( this ),
			provider = page.find( "#weatherSelect" );

		button.prop( "disabled", true );

		OSApp.Weather.testAPIKey( key.val(), provider.val(), function( result ) {
			if ( result === true ) {
				key.parent().find( ".ui-icon-alert" ).hide();
				key.parent().removeClass( "red" ).addClass( "green" );
			} else {
				key.parent().find( ".ui-icon-alert" ).removeClass( "hidden" ).show();
				key.parent().removeClass( "green" ).addClass( "red" );
			}
			button.prop( "disabled", false );
		} );
	} );

	page.find( "#fetch-pws" ).on( "click", function() {
		var button = $( this ),
			pwsInput = page.find( "#wtpws" ),
			station = ( pwsInput.val() || "" ).trim(),
			key = page.find( "#wtkey" ).val();

		if ( station === "" ) {
			return;
		}

		button.prop( "disabled", true );

		OSApp.Weather.getWUStationLocation( station, key, function( result ) {
			if ( result ) {
				pwsInput.parent().find( ".ui-icon-alert" ).hide();
				pwsInput.parent().removeClass( "red" ).addClass( "green" );

				// Persist the station ID in the weather adjustment options
				var wtoButton = page.find( "#wto" );
				if ( wtoButton.length && wtoButton.val() !== undefined ) {
					wtoButton.val( OSApp.Utils.escapeJSON( $.extend( {}, OSApp.Utils.unescapeJSON( wtoButton.val() ), { pws: station } ) ) );
				}

				// Adopt the station's GPS coordinates as the controller location
				if ( typeof result === "object" && typeof result.lat === "number" && typeof result.lon === "number" ) {
					var lat = parseFloat( result.lat ).toFixed( 5 ),
						lon = parseFloat( result.lon ).toFixed( 5 ),
						loc = page.find( "#loc" );

					loc.val( [ lat, lon ] ).addClass( "green" );
					page.find( "#o1" ).selectmenu( "disable" );
					OSApp.Options.coordsToLocation( lat, lon, function( name ) {
						loc.find( "span" ).text( name );
					} );
				}

				header.eq( 2 ).prop( "disabled", false );
				page.find( ".submit" ).addClass( "hasChanges" );
			} else {
				pwsInput.parent().find( ".ui-icon-alert" ).removeClass( "hidden" ).show();
				pwsInput.parent().removeClass( "green" ).addClass( "red" );
				OSApp.Errors.showError( OSApp.Language._( "The weather station could not be found." ) );
			}

			button.prop( "disabled", false );
		} );
	} );

	page.find( "#wtpws" ).on( "change input", function() {
		var station = ( $( this ).val() || "" ).trim(),
			wtoButton = page.find( "#wto" );

		$( this ).parent().find( ".ui-icon-alert" ).hide();
		$( this ).parent().removeClass( "red green" );

		if ( wtoButton.length && wtoButton.val() !== undefined ) {
			wtoButton.val( OSApp.Utils.escapeJSON( $.extend( {}, OSApp.Utils.unescapeJSON( wtoButton.val() ), { pws: station } ) ) );
			header.eq( 2 ).prop( "disabled", false );
			page.find( ".submit" ).addClass( "hasChanges" );
		}
	} );

	page.find( "#weatherSelect" ).on( "change", function() {
		//remove status from API key entry to prompt re-verify
		page.find( "#wtkey" ).siblings( ".help-icon" ).hide();
		page.find( "#wtkey" ).parent().removeClass( "red green" );
		//make API key input appear if needed
		page.find( "#wtkey" ).parents( ".ui-field-contain" ).toggleClass( "hidden", !(OSApp.Weather.getWeatherProviderById( this.value ).needsKey));
		//show the PWS station lookup only for Weather Underground
		page.find( ".pws-field" ).toggleClass( "hidden", this.value !== "WU" );
		//change wto value based on new selection
		let curr = OSApp.Utils.unescapeJSON(page.find( "#wto" ).val());
		curr.provider = this.value;
		page.find( "#wtkey" ).prop( "value", "" );
		page.find( "#wtkey" ).parent().addClass( "red" );
		page.find( "#wto" ).prop( "value", OSApp.Utils.escapeJSON(curr));
		header.eq( 2 ).prop( "disabled", false );
		page.find( ".submit" ).addClass( "hasChanges" );
	} );

	page.find( "#mda" ).on( "click", function() {
		//change wto value based on selected or not
		const curr = OSApp.Utils.unescapeJSON(page.find( "#wto" ).val());
		if ( this.checked ){
			curr.mda = 100;
		} else {
			curr.mda = 0;
		}
		page.find( "#wto" ).prop( "value", OSApp.Utils.escapeJSON(curr));
	} );

	page.find( ".help-icon" ).on( "click", OSApp.UIDom.showHelpText );

	page.find( ".duration-field button:not(.help-icon)" ).on( "click", function() {
		var dur = $( this ),
			id = dur.attr( "id" ),
			name = page.find( "label[for='" + id + "']" ).text(),
			helptext = dur.parent().find( ".help-icon" ).data( "helptext" ),
			max = 240;

		header.eq( 2 ).prop( "disabled", false );
		page.find( ".submit" ).addClass( "hasChanges" );

		if ( id === "ip_addr" || id === "gateway" || id === "dns" || id === "ntp_addr" || id === "subnet" ) {
			OSApp.UIDom.showIPRequest( {
				title: name,
				ip: dur.val().split( "." ),
				callback: function( ip ) {
					dur.val( ip.join( "." ) ).text( ip.join( "." ) );
				}
			} );
		} else if ( id === "o19" || id === "o38" ) {
			OSApp.UIDom.showSingleDurationInput( {
				data: dur.val(),
				title: name,
				callback: function( result ) {
					dur.val( result ).text( result + "s" );
				},
				label: OSApp.Language._( "Seconds" ),
				maximum: 600,
				minimum: -600,
				helptext: helptext
			} );
		} else if ( id === "o30" ) {
			OSApp.UIDom.showSingleDurationInput( {
				data: dur.val(),
				title: name,
				callback: function( result ) {
					dur.val( result ).text( result + "ms" );
				},
				label: OSApp.Language._( "Milliseconds" ),
				maximum: 2000,
				helptext: helptext
			} );
		} else if ( id === "o20" || id === "o39" ) {
			OSApp.UIDom.showSingleDurationInput( {
				data: dur.val(),
				title: name,
				callback: function( result ) {
					dur.val( result ).text( result + "s" );
				},
				label: OSApp.Language._( "Seconds" ),
				maximum: 600,
				minimum: -600,
				helptext: helptext
			} );
		} else if ( id === "o23" ) {
			OSApp.UIDom.showSingleDurationInput( {
				data: dur.val(),
				title: name,
				callback: function( result ) {
					dur.val( result ).text( result + "%" );
				},
				label: OSApp.Language._( "% Watering" ),
				maximum: 250,
				helptext: helptext
			} );
		} else if ( id === "o17" ) {
			var min = -600;
			max = 600;

			OSApp.UIDom.showSingleDurationInput( {
				data: dur.val(),
				title: name,
				label: OSApp.Language._( "Seconds" ),
				callback: function( result ) {
					dur.val( result );
					dur.text( OSApp.Dates.dhms2str( OSApp.Dates.sec2dhms( result ) ) );
				},
				maximum: max,
				minimum: min
			} );
		} else if ( id === "o54" || id === "o55" || id === "o56" || id === "o57" ) {
			OSApp.UIDom.showSingleDurationInput( {
				data: dur.val(),
				title: name,
				callback: function( result ) {
					dur.val( result ).text( result + "m" );
				},
				label: OSApp.Language._( "Minutes" ),
				maximum: 240,
				minimum: 0,
				helptext: helptext
			} );
		} else if ( id === "imin" ) {
			OSApp.UIDom.showSingleDurationInput( {
				data: dur.val(),
				title: name,
				callback: function( result ) {
					dur.val( result ).text( result + "mA" );
				},
				label: OSApp.Language._( "Milliamperes" ),
				maximum: 1000,
				helptext: helptext
			} );
		} else if ( id === "imax" ) {
			OSApp.UIDom.showSingleDurationInput( {
				data: dur.val(),
				title: name,
				callback: function( result ) {
					dur.val( result ).text( result + "mA" );
				},
				label: OSApp.Language._( "Milliamperes" ),
				maximum: 2550,
				minimum: 0,
				helptext: helptext
			} );
		}

		return false;
	} );

	page.find( "#o2" ).on( "change", function() {
		var ntp = $( this ).is( ":checked" );

		// Switch state of device time input based on NTP status
		page.find( ".datetime-input button" ).prop( "disabled", ntp );

		// Switch the NTP IP address field when NTP is used
		page.find( "#ntp_addr" ).parents( ".ui-field-contain" ).toggleClass( "hidden", !ntp );
	} );

	page.find( "#displayOption").on( "change", function() {
		localStorage.displayOption = page.find( "#displayOption").val();
	});

	page.find( "#aiAssistantEnabled" ).on( "change", function() {
		if ( OSApp.AIAssistant && OSApp.AIAssistant.setEnabled ) {
			OSApp.AIAssistant.setEnabled( $( this ).val() === "1" );
		}
	});

	page.find( "#o18,#o37" ).on( "change", function() {
		page.find( "#o19,#o20" ).parents( ".ui-field-contain" ).toggle( parseInt( page.find( "#o18" ).val() ) === 0 ? false : true );
		if ( typeof OSApp.currentSession.controller.options.mas2 !== "undefined" ) {
			page.find( "#o38,#o39" ).parents( ".ui-field-contain" ).toggle( parseInt( page.find( "#o37" ).val() ) === 0 ? false : true );
		}
	} );

	page.find( "#o31" ).on( "change", function() {
		var methodId = parseInt( this.value, 10 ),
			adjustmentOptions = page.find( "#wto" );

		// Switch state of water level input based on weather algorithm status
		page.find( "#o23" ).prop( "disabled", ( methodId === 0 ? false : true ) );

		normalizeWeatherAdjustmentOptions( methodId );

		// Switch the state of adjustment options based on the selected method
		adjustmentOptions.parents( ".ui-field-contain" ).toggleClass( "hidden", methodId === 0 );
		if ( methodId !== 0 ) {
			adjustmentOptions.click();
		}
		page.find( "#mda" ).parents( ".ui-field-contain" ).toggleClass("hidden", methodId === 3 || methodId === 1 ? false : true );

		// Ensure checkbox display is correct
		if ( page.find( "#mda" ).is(':checked')) {
			page.find( "#mdaLabel").removeClass("ui-checkbox-off").addClass("ui-checkbox-on");
			page.find( "#mda" ).prop("checked", true);
		} else {
			page.find( "#mdaLabel").removeClass("ui-checkbox-on").addClass("ui-checkbox-off");
			page.find( "#mda" ).prop("checked", false);
		}
	} );

	page.find( "#wtkey" ).on( "change input", function() {

		// Hide the invalid key status after change
		page.find( "#wtkey" ).siblings( ".help-icon" ).hide();
		page.find( "#wtkey" ).parent().removeClass( "red green" );
		if( page.find( "#wtkey" ).prop( "value" ) === "" ) page.find( "#wtkey" ).parent().addClass( "red" );
	} );

	page.find( "#push-endpoint" ).on( "change blur", function() {
		if ( OSApp.Push && typeof OSApp.Push.configure === "function" ) {
			OSApp.Push.configure( ( $( this ).val() || "" ).trim() );
		}
	} );

	page.find( "#push-en" ).on( "change", function() {
		var enabled = $( this ).is( ":checked" );
		var en = enabled ? 1 : 0;
		// Enable/disable the controller's own push-out (SOPT_PUSH_OPTS).
		var encoded = encodeURIComponent( JSON.stringify( { en: en } ).slice( 1, -1 ) );
		OSApp.Firmware.sendToOS( "/co?pw=&push=" + encoded ).always( function() {
			if ( OSApp.currentSession.controller && OSApp.currentSession.controller.settings ) {
				if ( !OSApp.currentSession.controller.settings.push ||
					typeof OSApp.currentSession.controller.settings.push !== "object" ) {
					OSApp.currentSession.controller.settings.push = {};
				}
				OSApp.currentSession.controller.settings.push.en = en;
			}
		} );
		// Enable/disable this install's FCM registration.
		if ( OSApp.Analog && typeof OSApp.Analog.setPushEnabled === "function" ) {
			OSApp.Analog.setPushEnabled( enabled );
		}
	} );

	page.find( "#o49" ).on( "click", function() {
		// bit = fixed firmware NOTIFY_* bit position (defines.h), NOT display order
		var eventGroups = [
			{
				title: OSApp.Language._( "Programs" ),
				events: [
					{ key: "program", bit: 0, label: OSApp.Language._( "Program Start" ) },
					{ key: "program_end", bit: 17, label: OSApp.Language._( "Program End" ) }
				]
			},
			{
				title: OSApp.Language._( "Sensors & Weather" ),
				events: [
					{ key: "sensor1", bit: 1, label: OSApp.Language._( "Sensor 1 Update" ) },
					{ key: "sensor2", bit: 6, label: OSApp.Language._( "Sensor 2 Update" ) },
					{ key: "flow", bit: 2, label: OSApp.Language._( "Flow Sensor Update" ) },
					{ key: "weather", bit: 3, label: OSApp.Language._( "Weather Adjustment Update" ) },
					{ key: "rain", bit: 7, label: OSApp.Language._( "Rain Delay Update" ) }
				]
			},
			{
				title: OSApp.Language._( "Stations & Flow" ),
				events: [
					{ key: "station", bit: 8, label: OSApp.Language._( "Station Start" ) },
					{ key: "run", bit: 5, label: OSApp.Language._( "Station Finish" ) },
					{ key: "flow_alert", bit: 9, label: OSApp.Language._( "Flow Alert" ) },
					{ key: "curr_alert", bit: 10, label: OSApp.Language._( "Under/Overcurrent Fault" ) },
					{ key: "noflow", bit: 12, label: OSApp.Language._( "No Flow Alert" ) },
					{ key: "pipe_burst", bit: 13, label: OSApp.Language._( "Pipe Burst Alert" ) },
					{ key: "monthly_report", bit: 11, label: OSApp.Language._( "Monthly Water Report" ) }
				]
			},
			{
				title: OSApp.Language._( "Alerts & Monitoring" ),
				events: [
					{ key: "warning_low", bit: 14, label: OSApp.Language._( "Monitoring-warnings level low" ) },
					{ key: "warning_med", bit: 15, label: OSApp.Language._( "Monitoring-warnings level medium" ) },
					{ key: "warning_high", bit: 16, label: OSApp.Language._( "Monitoring-warnings level high" ) },
					{ key: "reboot", bit: 4, label: OSApp.Language._( "Controller Reboot" ) }
				]
			}
		];
		var events = [];
		var button = this, curr = parseInt( button.value ), inputs = "", ife = 0;
		$.each( eventGroups, function( _, group ) {
			if ( group.events && group.events.length ) {
				inputs += "<div class='ui-field-contain' style='margin:0 0 .4em 0;'><div class='ui-bar ui-bar-a'>" + group.title + "</div>";
				$.each( group.events, function( _, event ) {
					events.push( event );
				} );
				inputs += "</div>";
			}
		} );

		let no_ife2 = typeof OSApp.currentSession.controller.options.ife2 === "undefined";
		let no_ife3 = typeof OSApp.currentSession.controller.options.ife3 === "undefined";
		inputs = "";
		$.each( eventGroups, function( _, group ) {
			if ( group.events && group.events.length ) {
				var groupInputs = "";
				$.each( group.events, function( _, event ) {
					groupInputs += "<label for='notif-" + event.key + "' style='display:flex;align-items:center;justify-content:space-between;padding:5px 0;margin:0;cursor:pointer;font-weight:normal;width:100%;box-sizing:border-box;'>" +
						"<span style='flex:1;padding-right:12px;font-size:0.9em;color:#333;'>" + event.label + "</span>" +
						"<input class='needsclick' data-role='none' id='notif-" + event.key + "' type='checkbox' style='margin:0;width:18px;height:18px;flex-shrink:0;cursor:pointer;' " +
						( OSApp.Utils.getBitFromByte( curr, event.bit ) ? "checked='checked'" : "" ) + ( ( no_ife2 && event.bit >= 8 ) || ( no_ife3 && event.bit >= 16 ) ? " disabled" : "" ) + ">" +
					"</label>";
				} );
				inputs += "<div style='margin-bottom:10px;'>" +
					"<div style='font-weight:bold;font-size:0.95em;margin:8px 0 4px 0;color:#2f5d7a;border-bottom:1px solid #eee;padding-bottom:2px;'>" + group.title + "</div>" +
					"<div style='display:flex;flex-direction:column;'>" + groupInputs + "</div>" +
				"</div>";
			}
		} );

		var popup = $(
			"<div data-role='popup' data-theme='a' style='padding:12px 16px;min-width:280px;max-width:340px;box-sizing:border-box;'>" +
				"<div style='font-weight:bold;font-size:1.05em;margin-bottom:10px;text-align:center;border-bottom:1px solid #ccc;padding-bottom:6px;color:#333;'>" + OSApp.Language._( "Select Notification Events" ) + "</div>" +
				"<div>" +
					inputs +
				"</div>" +
				"<div style='margin-top:12px;text-align:center;'>" +
					"<input data-wrapper-class='attrib-submit' class='submit' data-theme='b' type='submit' value='" + OSApp.Language._( "Submit" ) + "' />" +
				"</div>" +
			"</div>" );

		popup.find( ".submit" ).on( "click", function() {
			$.each( events, function( _, event ) {
				ife |= popup.find( "#notif-" + event.key ).is( ":checked" ) << event.bit;
			} );
			popup.popup( "close" );

			if ( ife > 0 ) {
				page.find( "#o49" ).addClass( "blue" );
			} else {
				page.find( "#o49" ).removeClass( "blue" );
			}

			if ( curr === ife ) {
				return;
			} else {
				button.value = ife;
				header.eq( 2 ).prop( "disabled", false );
				page.find( ".submit" ).addClass( "hasChanges" );
			}
		} );

		OSApp.UIDom.openPopup( popup );
	} );

	function generateDefaultSubscribeTopic() {
		var topic;
		if ( OSApp.currentSession.controller.settings.mac ) {
			topic = OSApp.currentSession.controller.settings.mac;
			topic = topic.replaceAll( ":", "" );
			topic = "OS-" + topic;
		} else {
			topic = "OS-mySprinkler";
		}

		return topic;
	}

	page.find( "#mqtt" ).on( "click", function() {
		var button = this, curr = button.value,
			options = $.extend( {}, {
				en: 0,
				host: "server",
				port: 1883,
				user: "",
				pass: "",
				pubt: "opensprinkler",
				subt: ""
			}, OSApp.Utils.unescapeJSON( curr ) );

		$( ".ui-popup-active" ).find( "[data-role='popup']" ).popup( "close" );

		var popup = $( "<div data-role='popup' data-theme='a' id='mqttSettings'>" +
				"<div data-role='header' data-theme='b'>" +
					"<h1>" + OSApp.Language._( "MQTT Settings" ) + "</h1>" +
				"</div>" +
				"<div class='ui-content'>" +
					"<label for='enable'>" + OSApp.Language._( "Enable" ) + "</label>" +
					"<input class='needsclick mqtt_enable' data-mini='true' data-iconpos='right' id='enable' type='checkbox' " +
						( options.en ? "checked='checked'" : "" ) + ">" +
					"<div class='ui-body'>" +
						"<div class='ui-grid-a' style='display:table;'>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='server' style='padding-top:10px'>" + OSApp.Language._( "Broker/Server" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='mqtt-input' type='text' id='server' data-mini='true' maxlength='64' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "broker" ) + "' value='" + options.host + "' required />" +
							"</div>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='port' style='padding-top:10px'>" + OSApp.Language._( "Port" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='mqtt-input' type='number' id='port' data-mini='true' pattern='[0-9]*' min='0' max='65535'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='1883' value='" + options.port + "' required />" +
							"</div>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='username' style='padding-top:10px'>" + OSApp.Language._( "Username" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='mqtt-input' type='text' id='username' data-mini='true' maxlength='50' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "username (optional)" ) + "' value='" + options.user + "' required />" +
							"</div>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='password' style='padding-top:10px'>" + OSApp.Language._( "Password" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='mqtt-input' type='password' id='password' data-mini='true' maxlength='100' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "password (optional)" ) + "' value='" + options.pass + "' required />" +
							"</div>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='pubt' style='padding-top:10px'>" + OSApp.Language._( "Publish Topic" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='mqtt-input' type='text' id='pubt' data-mini='true' maxlength='24' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "publish topic" ) + "' value='" + options.pubt + "' required />" +
							"</div>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='subt' style='padding-top:10px'>" + OSApp.Language._( "Subscribe Topic" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='mqtt-input' type='text' id='subt' data-mini='true' maxlength='24' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "subscribe topic" ) + "' value='" + options.subt + "' required />" +
								"<div data-role='controlgroup' data-mini='true' data-type='horizontal'>" +
								"<button data-theme='a' id='defaultsubt'>" + OSApp.Language._( "Use Default" ) + "</button><button data-theme='a' id='clearsubt'>" + OSApp.Language._( "Clear" ) + "</button>" +
								"</div>" +
							"</div>" +
						"</div>" +
					"</div>" +
					"<button class='submit' data-theme='b'>" + OSApp.Language._( "Submit" ) + "</button>" +
				"</div>" +
			"</div>" );

		popup.find( "#defaultsubt" ).on( "click", function() {
			popup.find( "#subt" ).val( generateDefaultSubscribeTopic() );
		} );

		popup.find( "#clearsubt" ).on( "click", function() {
			popup.find( "#subt" ).val( "" );
		} );

		popup.find( "#enable" ).on( "change", function() {
			if ( this.checked ) {
				popup.find( ".mqtt-input" ).textinput( "enable" );
			} else {
				popup.find( ".mqtt-input" ).textinput( "disable" );
			}
		} );

		popup.find( ".submit" ).on( "click", function() {
			var options = {
				en: ( popup.find( "#enable" ).prop( "checked" ) ? 1 : 0 ),
				host: popup.find( "#server" ).val(),
				port: parseInt( popup.find( "#port" ).val() ),
				user: popup.find( "#username" ).val(),
				pass: popup.find( "#password" ).val(),
				pubt: popup.find( "#pubt" ).val(),
				subt: popup.find( "#subt" ).val()
			};

			if ( options.en ) {
				page.find( "#mqtt" ).addClass( "blue" )
						} else {
				page.find( "#mqtt" ).removeClass( "blue" )
			}

			popup.popup( "close" );
			if ( curr === OSApp.Utils.escapeJSON( options ) ) {
				return;
			} else {
				$(button).val( OSApp.Utils.escapeJSON( options ) );
				header.eq( 2 ).prop( "disabled", false );
				page.find( ".submit" ).addClass( "hasChanges" );
			}
		} );

		popup.css( "max-width", "380px" );

		OSApp.UIDom.openPopup( popup, { positionTo: "window" } );
    } );

	page.find( "#influxdb" ).on( "click", function() {
		var button = this, curr = button.value,
			options = $.extend( {}, {
				en: 0,
				url: "server",
				port: 8086,
				org: "",
				bucket: "",
				token: "token"
			}, OSApp.Utils.unescapeJSON( curr ) );

		$( ".ui-popup-active" ).find( "[data-role='popup']" ).popup( "close" );

		var popup = $( "<div data-role='popup' data-theme='a' id='influxdbSettings'>" +
				"<div data-role='header' data-theme='b'>" +
					"<h1>" + OSApp.Language._( "InfluxDB Settings" ) + "</h1>" +
				"</div>" +
				"<div class='ui-content'>" +
					"<label for='enable'>" + OSApp.Language._( "Enable" ) + "</label>" +
					"<input class='needsclick influxdb_enable' data-mini='true' data-iconpos='right' id='enable' type='checkbox' " +
						( options.en ? "checked='checked'" : "" ) + ">" +
					"<div class='ui-body'>" +
						"<div class='ui-grid-a' style='display:table;'>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='url' style='padding-top:10px'>" + OSApp.Language._( "URL" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='influxdb-input' type='text' id='url' data-mini='true' maxlength='200' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "url" ) + "' value='" + options.url + "' required />" +
							"</div>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='port' style='padding-top:10px'>" + OSApp.Language._( "Port" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='influxdb-input' type='number' id='port' data-mini='true' pattern='[0-9]*' min='0' max='65535'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='8086' value='" + options.port + "' required />" +
							"</div>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='org' style='padding-top:10px'>" + OSApp.Language._( "Org" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='influxdb-input' type='text' id='org' data-mini='true' maxlength='100' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "Org" ) + "' value='" + options.org + "' required />" +
							"</div>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='bucket' style='padding-top:10px'>" + OSApp.Language._( "Bucket" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='influxdb-input' type='text' id='bucket' data-mini='true' maxlength='100' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "Bucket" ) + "' value='" + options.bucket + "' required />" +
							"</div>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='token' style='padding-top:10px'>" + OSApp.Language._( "Token" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='influxdb-input' type='text' id='token' data-mini='true' maxlength='100' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "Token" ) + "' value='" + options.token + "' required />" +
							"</div>" +
						"</div>" +
					"</div>" +
					"<button class='submit' data-theme='b'>" + OSApp.Language._( "Submit" ) + "</button>" +
				"</div>" +
			"</div>" );

		popup.find( "#enable" ).on( "change", function() {
			if ( this.checked ) {
				popup.find( ".influxdb-input" ).textinput( "enable" );
			} else {
				popup.find( ".influxdb-input" ).textinput( "disable" );
			}
		} );

		popup.find( ".submit" ).on( "click", function() {
			var options = {
				en: ( popup.find( "#enable" ).prop( "checked" ) ? 1 : 0 ),
				url: popup.find( "#url" ).val(),
				port: parseInt( popup.find( "#port" ).val() ),
				org: popup.find( "#org" ).val(),
				bucket: popup.find( "#bucket" ).val(),
				token: popup.find( "#token" ).val()
			};

			popup.popup( "close" );
			if ( curr === OSApp.Utils.escapeJSON( options ) ) {
				return;
			} else {
				$(button).val( OSApp.Utils.escapeJSON( options ) );
				header.eq( 2 ).prop( "disabled", false );
				page.find( ".submit" ).addClass( "hasChanges" );
			}
		} );

		popup.css( "max-width", "380px" );

		OSApp.UIDom.openPopup( popup, { positionTo: "window" } );
    } );

	page.find( "#email" ).on( "click", function() {
		var button = this, curr = button.value,
			options = $.extend( {}, {
				en: 0,
				host: "smtp.gmail.com",
				port: 465,
				user: "",
				login: "",
				pass: "",
				recipient: ""
			}, OSApp.Utils.unescapeJSON( curr ) );

		$( ".ui-popup-active" ).find( "[data-role='popup']" ).popup( "close" );

		var popup = $( "<div data-role='popup' data-theme='a' id='emailSettings'>" +
				"<div data-role='header' data-theme='b'>" +
					"<h1>" + OSApp.Language._( "Email Settings" ) + "</h1>" +
				"</div>" +
				"<div class='ui-content'>" +
					"<label for='enable'>" + OSApp.Language._( "Enable" ) + "</label>" +
					"<input class='needsclick email_enable' data-mini='true' data-iconpos='right' id='enable' type='checkbox' " +
						( options.en ? "checked='checked'" : "" ) + ">" +
					"<div class='ui-body'>" +
						"<div class='ui-grid-a' style='display:table;'>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='server' style='padding-top:10px'>" + OSApp.Language._( "SMTP Server" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='email-input' type='text' id='server' data-mini='true' maxlength='64' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "smtp.gmail.com" ) + "' value='" + options.host + "' required />" +
							"</div>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='port' style='padding-top:10px'>" + OSApp.Language._( "Port" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='email-input' type='number' id='port' data-mini='true' pattern='[0-9]*' min='0' max='65535'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='465' value='" + options.port + "' required />" +
							"</div>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='username' style='padding-top:10px'>" + OSApp.Language._( "Sender Email" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='email-input' type='text' id='username' data-mini='true' maxlength='64' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "user@gmail.com" ) + "' value='" + options.user + "' required />" +
							"</div>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='smtplogin' style='padding-top:10px'>" + OSApp.Language._( "SMTP Username" ) +
								"<button data-helptext='" +
									OSApp.Language._( "Optional: SMTP login username. If empty, the sender email address is used for authentication." ) +
									"' class='help-icon btn-no-border ui-btn ui-icon-info ui-btn-icon-notext'></button>" +
								"</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='email-input' type='text' id='smtplogin' data-mini='true' maxlength='64' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "optional" ) + "' value='" + ( options.login || "" ) + "' />" +
							"</div>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='password' style='padding-top:10px'>" + OSApp.Language._( "App Password" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='email-input' type='password' id='password' data-mini='true' maxlength='64' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "app password" ) + "' value='" + options.pass + "' required />" +
							"</div>" +
							"<div class='ui-block-a' style='width:40%'>" +
								"<label for='recipient' style='padding-top:10px'>" + OSApp.Language._( "Recipient Email" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:60%'>" +
								"<input class='email-input' type='text' id='recipient' data-mini='true' maxlength='64' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( options.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "user@gmail.com" ) + "' value='" + options.recipient + "' required />" +
							"</div>" +
						"</div>" +
					"</div>" +
					"<button class='submit' data-theme='b'>" + OSApp.Language._( "Submit" ) + "</button>" +
				"</div>" +
			"</div>" );

		popup.find( "#enable" ).on( "change", function() {
			if ( this.checked ) {
				popup.find( ".email-input" ).textinput( "enable" );
			} else {
				popup.find( ".email-input" ).textinput( "disable" );
			}
		} );

		popup.find( ".submit" ).on( "click", function() {
			var loginVal = popup.find( "#smtplogin" ).val().trim();
			var options = {
				en: ( popup.find( "#enable" ).prop( "checked" ) ? 1 : 0 ),
				host: popup.find( "#server" ).val(),
				port: parseInt( popup.find( "#port" ).val() ),
				user: popup.find( "#username" ).val(),
				login: loginVal,
				pass: popup.find( "#password" ).val(),
				recipient: popup.find( "#recipient" ).val()
			};

			if ( options.en ) {
				page.find( "#email" ).addClass( "blue" );
			} else {
				page.find( "#email" ).removeClass( "blue" );
			}

			popup.popup( "close" );
			if ( curr === OSApp.Utils.escapeJSON( options ) ) {
				return;
			} else {
				$(button).val( OSApp.Utils.escapeJSON( options ) );
				header.eq( 2 ).prop( "disabled", false );
				page.find( ".submit" ).addClass( "hasChanges" );
			}
		} );

		popup.css( "max-width", "380px" );

		OSApp.UIDom.openPopup( popup, { positionTo: "window" } );
	} );

	page.find( "#otc" ).on( "click", function() {
		var button = this, curr = button.value,
			currentOptions = $.extend( {}, {
				en: 0,
				token: "",
				server: "ws.cloud.openthings.io",
				port: 80
			}, OSApp.Utils.unescapeJSON( curr ) );

		$( ".ui-popup-active" ).find( "[data-role='popup']" ).popup( "close" );

		var popup = $( "<div data-role='popup' data-theme='a' id='otcSettings'>" +
				"<div data-role='header' data-theme='b'>" +
					"<h1>" + OSApp.Language._( "OpenThings Cloud (OTC) Settings" ) + "</h1>" +
				"</div>" +
				"<div class='ui-content'>" +
					"<label for='enable'>" + OSApp.Language._( "Enable" ) + "</label>" +
					"<input class='needsclick otc_enable' data-mini='true' data-iconpos='right' id='enable' type='checkbox' " +
						( currentOptions.en ? "checked='checked'" : "" ) + ">" +
					"<div class='ui-body'>" +
						"<div class='ui-grid-a' style='display:table;'>" +
							"<div class='ui-block-a' style='width:25%'>" +
								"<label for='token' style='padding-top:10px'>" + OSApp.Language._( "Token" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:75%'>" +
								"<input class='otc-input' type='text' id='token' data-mini='true' maxlength='36' autocomplete='off' autocorrect='off' autocapitalize='off' spellcheck='false'" +
									( currentOptions.en ? "" : "disabled='disabled'" ) + " placeholder='" + OSApp.Language._( "token" ) + "' value='" + currentOptions.token + "' required />" +
							"</div>" +
							"<div class='ui-block-a' style='width:25%'>" +
								"<label for='server' style='padding-top:10px'>" + OSApp.Language._( "Server" ) + "</label>" +
							"</div>" +
							"<div class='ui-block-b' style='width:75%'>" +
								OSApp.Utils.buildOtcServerSelectHtml( "server", currentOptions.server, currentOptions.port, { noCustom: true, noEdit: true } ) +
							"</div>" +
						"</div>" +
					"</div>" +
					"<button class='submit' data-theme='b'>" + OSApp.Language._( "Submit" ) + "</button>" +
				"</div>" +
			"</div>" );

		popup.find( "#enable" ).on( "change", function() {
			if ( this.checked ) {
				popup.find( ".otc-input" ).textinput( "enable" );
				try { popup.find( "#server" ).selectmenu( "enable" ); } catch( e ) { void e; }
			} else {
				popup.find( ".otc-input" ).textinput( "disable" );
				try { popup.find( "#server" ).selectmenu( "disable" ); } catch( e ) { void e; }
			}
		} );
		popup.find( ".submit" ).on( "click", function() {
			var token = popup.find( "#token" ).val().trim();

			if ( popup.find( "#enable" ).prop( "checked" ) && token !== currentOptions.token && !OSApp.Utils.isOtcTokenFormat( token ) ) {
				OSApp.Errors.showError( OSApp.Language._( "Invalid OTC token format. Token must start with 'OT' followed by at least 30 alphanumeric characters." ) );
				return;
			}

			var serverOpt = popup.find( "#server option:selected" );
			var serverStr = String( serverOpt.data( "server" ) );
			var portNum = OSApp.Utils.deriveOtcPort( serverStr );

			var options = {
				en: ( popup.find( "#enable" ).prop( "checked" ) ? 1 : 0 ),
				token: token,
				server: serverStr,
				port: isNaN( portNum ) ? OSApp.Utils.DEFAULT_OTC_PORT : portNum
			};

			if ( options.en ) {
				page.find( "#otc" ).addClass( "blue" );
			} else {
				page.find( "#otc" ).removeClass("blue");
			}

			popup.popup( "close" );
			if ( curr === OSApp.Utils.escapeJSON( options ) ) {
				return;
			} else {
				$(button).val( OSApp.Utils.escapeJSON( options ) );
				header.eq( 2 ).prop( "disabled", false );
				page.find( ".submit" ).addClass( "hasChanges" );
			}
		} );

		popup.css( "max-width", "380px" );

		OSApp.UIDom.openPopup( popup, { positionTo: "window" } );

		if ( !currentOptions.en ) {
			try { popup.find( "#server" ).selectmenu( "disable" ); } catch( e ) { void e; }
		}
    } );

	page.find( ".datetime-input" ).on( "click", function() {
		var input = $( this ).find( "button" );

		if ( input.prop( "disabled" ) ) {
			return;
		}

		header.eq( 2 ).prop( "disabled", false );
		page.find( ".submit" ).addClass( "hasChanges" );

		// Show date time input popup
		OSApp.UIDom.showDateTimeInput( input.val(), function( data ) {
			input.text( OSApp.Dates.dateToString( data ).slice( 0, -3 ) ).val( Math.round( data.getTime() / 1000 ) );
		} );
		return false;
	} );

	page.one( "pagehide", function() {
		page.remove();
	} );

	header.eq( 2 ).prop( "disabled", true );

	$( "#os-options" ).remove();
	$.mobile.pageContainer.append( page );
};

OSApp.Options.coordsToLocation = function( lat, lon, callback, fallback ) {
	callback = callback || function() {};
	fallback = fallback || lat + "," + lon;

	// GOOGLEMAPSAPIKEY is injected at build time (scripts/appGMK.sh); an empty key
	// makes the Geocoding API answer REQUEST_DENIED and the UI silently falls back.
	$.getJSON( "https://maps.googleapis.com/maps/api/geocode/json?latlng=" + lat + "," + lon +
		"&key=GOOGLEMAPSAPIKEY" +
		"&result_type=locality|sublocality|administrative_area_level_1|country", function( data ) {
		if ( data.results.length === 0 ) {
			callback( fallback );
			return;
		}

		data = data.results;
		fallback = data[ 0 ].formatted_address;

		var hasEnd = false;

		for ( var item in data ) {
			if ( Object.prototype.hasOwnProperty.call(data,  item ) ) {
				if ( $.inArray( "locality", data[ item ].types ) > -1 ||
					 $.inArray( "sublocality", data[ item ].types ) > -1 ||
					 $.inArray( "postal_code", data[ item ].types ) > -1 ||
					 $.inArray( "street_address", data[ item ].types ) > -1 ) {
						hasEnd = true;
						break;
				}
			}
		}

		if ( hasEnd === false ) {
			callback( fallback );
			return;
		}

		data = data[ item ].address_components;

		var location = "",
			country = "";

		hasEnd = false;

		for ( item in data ) {
			if ( Object.prototype.hasOwnProperty.call(data,  item ) && !hasEnd ) {
				if ( location === "" && $.inArray( "locality", data[ item ].types ) > -1 ) {
					location = data[ item ].long_name + ", " + location;
				}

				if ( location === "" && $.inArray( "sublocality", data[ item ].types ) > -1 ) {
					location = data[ item ].long_name + ", " + location;
				}

				if ( $.inArray( "administrative_area_level_1", data[ item ].types ) > -1 ) {
					location += data[ item ].long_name;
					hasEnd = true;
				}

				if ( $.inArray( "country", data[ item ].types ) > -1 ) {
					country = data[ item ].long_name;
				}
			}
		}

		if ( !hasEnd ) {
			location += country;
		}

		callback( location );
	} );
};

OSApp.Options.overlayMap = function( callback ) {
	callback = callback || function() {};

	// Looks up the location and shows a list possible matches for selection
	// Returns the selection to the callback
	$( "#location-list" ).popup( "destroy" ).remove();
	$.mobile.loading( "show" );

	var popup = $( "<div data-role='popup' id='location-list' data-theme='a' style='background-color:rgb(229, 227, 223);'>" +
			"<a href='#' data-rel='back' class='ui-btn ui-corner-all ui-shadow ui-btn-b ui-icon-delete ui-btn-icon-notext ui-btn-right'>" + OSApp.Language._( "Close" ) + "</a>" +
				"<iframe style='border:none' src='" + OSApp.UIDom.getAppURLPath() + "map.html' width='100%' height='100%' seamless=''></iframe>" +
		"</div>" ),
		getCurrentLocation = function( callback ) {
			callback = callback || function( result ) {
				if ( result ) {
					iframe.get( 0 ).contentWindow.postMessage( {
						type: "currentLocation",
						payload: {
							lat: result.coords.latitude,
							lon: result.coords.longitude
						}
					}, "*" );
				}
			};

			var exit = function( result ) {
					clearTimeout( loadMsg );
					$.mobile.loading( "hide" );

					if ( !result ) {
						OSApp.Errors.showError( OSApp.Language._( "Unable to retrieve your current location" ) );
					}

					callback( result );
				},
				loadMsg;

			try {
				loadMsg = setTimeout( function() {
					$.mobile.loading( "show", {
						html: "<div class='logo'></div><h1 style='padding-top:5px'>" + OSApp.Language._( "Attempting to retrieve your current location" ) + "</h1></p>",
						textVisible: true,
						theme: "b"
					} );
				}, 100 );
				navigator.geolocation.getCurrentPosition( function( position ) {
					clearTimeout( loadMsg );
					exit( position );
				}, function() {
					exit( false );
				}, { timeout: 10000 } );
				//eslint-disable-next-line no-unused-vars
			} catch ( err ) { exit( false ); }
		},
		updateMapStations = function( latitude, longitude, bounds ) {
			var key = $( "#wtkey" ).val();
			if ( key === "" ) {
				return;
			}

			$.ajax( {
				url: "https://api.weather.com/v3/location/near?format=json&product=pws&apiKey=" + key +
						"&geocode=" + encodeURIComponent( latitude ) + "," + encodeURIComponent( longitude ),
				cache: true
			} ).done( function( data ) {
				var sortedData = [];

				data.location.stationId.forEach( function( id, index ) {
					sortedData.push( {
						id: id,
						lat: data.location.latitude[ index ],
						lon: data.location.longitude[ index ],
						message: data.location.stationId[ index ]
					} );
				} );

				// Limit to stations within the currently visible map area so the
				// markers match the viewport the user is looking at. Fall back to
				// the full nearest-station list if none fall inside the bounds
				// (e.g. when zoomed in tightly on a sparsely covered region).
				if ( Array.isArray( bounds ) && bounds.length === 4 ) {
					var inView = sortedData.filter( function( station ) {
						return station.lat >= bounds[ 0 ] && station.lat <= bounds[ 2 ] &&
							station.lon >= bounds[ 1 ] && station.lon <= bounds[ 3 ];
					} );

					if ( inView.length > 0 ) {
						sortedData = inView;
					}
				}

				if ( sortedData.length > 0 ) {
					sortedData = encodeURIComponent( JSON.stringify( sortedData ) );
					iframe.get( 0 ).contentWindow.postMessage( {
						type: "pwsData",
						payload: sortedData
					}, "*" );
				}
			} );
		},
		iframe = popup.find( "iframe" ),
		locInput = $( "#loc" ).val(),
		current = {
			lat: locInput.match( OSApp.Constants.regex.GPS ) ? locInput.split( "," )[ 0 ] : OSApp.currentSession.coordinates[ 0 ],
			lon: locInput.match( OSApp.Constants.regex.GPS ) ? locInput.split( "," )[ 1 ] : OSApp.currentSession.coordinates[ 1 ]
		},
		dataSent = false;

	// Wire in listener for communication from iframe
	$.mobile.window.off( "message onmessage" ).on( "message onmessage", function( e ) {
		var data = e.originalEvent.data;

		if ( typeof data.WS !== "undefined" ) {
			var coords = data.WS.split( "," );
			callback( coords.length > 1 ? coords : data.WS, data.station );
			dataSent = true;
			popup.popup( "destroy" ).remove();
		} else if ( data.loaded === true ) {
			$.mobile.loading( "hide" );
		} else if ( typeof data.location === "object" ) {
			updateMapStations( data.location[ 0 ], data.location[ 1 ], data.bounds );
		} else if ( data.dismissKeyboard === true ) {
			document.activeElement.blur();
		} else if ( data.getLocation === true ) {
			getCurrentLocation();
		}
	} );

	iframe.one( "load", function() {
		if ( current.lat === 0 && current.lon === 0 ) {
			getCurrentLocation();
		}

		this.contentWindow.postMessage( {
			type: "startLocation",
			payload: {
				start: current
			}
		}, "*" );
	} );

	popup.one( "popupafterclose", function() {
		if ( dataSent === false ) {
			callback( false );
		}
	} );

	OSApp.UIDom.openPopup( popup, {
		beforeposition: function() {
			popup.css( {
				width: window.innerWidth - 36,
				height: window.innerHeight - 28
			} );
		},
		x: 0,
		y: 0
	} );

	updateMapStations( current.lat, current.lon );
};
