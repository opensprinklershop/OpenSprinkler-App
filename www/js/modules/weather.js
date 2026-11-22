/* global SunCalc, $ */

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
OSApp.Weather = OSApp.Weather || {};

OSApp.Weather.Constants = {

	// Do NOT use Language._ to translate these here during definition. Do it when rendering!
	adjustmentMethods: [
        { name: "Manual", id: 0 },
        { name: "Zimmerman", id: 1 },
        { name: "Auto Rain Delay", id: 2 },
		{ name: "ETo", id: 3 },
		{ name: "Monthly", id:4 }
    ],

	// Ensure error codes align with App errors.ts (codes > 0) and HTTP error codes in Firmware defines.h (codes < 0)
	// Do NOT use Language._ to translate these here during definition. Do it when rendering!
	// FIXME: all enums should follow the pattern of an array with objects with id/name. Example: [{id: -4, name: "Empty Response"}]
	weatherErrors: {
		"-4":	"Empty Response",
		"-3":	"Timed Out",
		"-2":	"Connection Failed",
		"-1":	"No Response",
		"0":	"Success",
		"1":	"Weather Data Error",
		"2":	"Location Error",
		"3":	"PWS Error",
		"4":	"Adjustment Method Error",
		"5":	"Adjustment Options Error",
		"10":	"Insufficient Weather Data",
		"11":	"Weather Data Incomplete",
		"12":	"Weather Data Request Failed",
		"20":	"Location Service API Error",
		"21":	"Location Not Found",
		"22":	"Invalid Location Format",
		"30":	"Invalid WUnderground PWS",
		"31":	"Invalid WUnderground Key",
		"32":	"PWS Authentication Error",
		"33":	"Unsupported PWS Method",
		"34":	"PWS Not Provided Error",
		"35":	"Missing Weather API Key",
		"40":	"Unsupported Adjustment Method",
		"41":	"No Adjustment Method Provided",
		"50":	"Corrupt Adjustment Options",
		"51":	"Missing Adjustment Option",
		"99":	"Unexpected Error"
	},

	// Weather status reason codes reported by the firmware (wtreason).
	// Must stay in sync with WT_REASON_* in Firmware weather.h.
	// Do NOT use Language._ to translate these here during definition. Do it when rendering!
	weatherReasons: {
		"0":	"Success",
		"1":	"Pending",
		"2":	"No Network Connection",
		"3":	"Low Memory",
		"4":	"Weather Server Not Configured",
		"5":	"Connection Failed",
		"6":	"Request Timed Out",
		"7":	"Empty Response",
		"8":	"No Response",
		"9":	"Weather Server Error",
		"10":	"Stale Data",
		"11":	"DNS Lookup Failed"
	}
};

// Weather functions
OSApp.Weather.showZimmermanAdjustmentOptions = function( button, callback ) {
	callback = callback || function() {};
	$( ".ui-popup-active" ).find( "[data-role='popup']" ).popup( "close" );

	// Sensitivity and baseline values for Humidity, Temp and Rainfall for Zimmerman adjustment
	var options = $.extend( {}, OSApp.Weather.getDefaultAdjustmentOptions( 1 ), OSApp.Utils.unescapeJSON( button.value ) ),

		// Enable Zimmerman extension to set weather conditions as baseline for adjustment
		hasBaseline = true;

	// OSPi stores in imperial so convert to metric and adjust to nearest 1/10ths of a degree and mm
	if ( OSApp.currentDevice.isMetric ) {
		options.bt = Math.round( ( ( options.bt - 32 ) * 5 / 9 ) * 10 ) / 10;
		options.br = Math.round( ( options.br * 25.4 ) * 10 ) / 10;
	}

	var popup = $( "<div data-role='popup' data-theme='a' id='adjustmentOptions'>" +
			"<div data-role='header' data-theme='b'>" +
				"<h1>" + OSApp.Language._( "Weather Adjustment Options" ) + "</h1>" +
			"</div>" +
			"<div class='ui-content'>" +
				"<p class='rain-desc center smaller'>" +
					OSApp.Language._( "Set the baseline weather conditions for your location. " ) +
					OSApp.Language._( "The Zimmerman method will adjust the watering duration based on differences from this reference point." ) +
				"</p>" +
				"<div class='ui-grid-b'>" +
					"<div class='ui-block-a'>" +
						"<label class='center'>" +
							OSApp.Language._( "Temp" ) + ( OSApp.currentDevice.isMetric ? " &#176;C" : " &#176;F" ) +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='bt' type='text' inputmode='decimal' " + ( OSApp.currentDevice.isMetric ? "min='-20' max='50'" : "min='0' max='120'" ) + " value='" + OSApp.Utils.formatNumber( options.bt, { useGrouping: false } ) + ( hasBaseline ? "'>" : "' disabled='disabled'>" ) +
					"</div>" +
					"<div class='ui-block-b'>" +
						"<label class='center'>" +
							OSApp.Language._( "Rain" ) + ( OSApp.currentDevice.isMetric ? " mm" : " \"" ) +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='br' type='text' inputmode='decimal' " + ( OSApp.currentDevice.isMetric ? "min='0' max='25' step='0.1'" : "min='0' max='1' step='0.01'" ) + " value='" + OSApp.Utils.formatNumber( options.br, { useGrouping: false } ) + ( hasBaseline ? "'>" : "' disabled='disabled'>" ) +
					"</div>" +
					"<div class='ui-block-c'>" +
						"<label class='center'>" +
							OSApp.Language._( "Humidity" ) + " %" +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='bh' type='number'  min='0' max='100' value='" + OSApp.Utils.formatNumber( options.bh, { useGrouping: false } ) + ( hasBaseline ? "'>" : "' disabled='disabled'>" ) +
					"</div>" +
				"</div>" +
				"<p class='rain-desc center smaller'>" +
					OSApp.Language._( "Set the sensitivity of the watering adjustment to changes in each of the above weather conditions." ) +
				"</p>" +
				"<span>" +
					"<fieldset class='ui-grid-b incr'>" +
						"<div class='ui-block-a'>" +
							"<a href='#' data-role='button' data-mini='true' data-corners='true' data-icon='plus' data-iconpos='bottom'></a>" +
						"</div>" +
						"<div class='ui-block-b'>" +
							"<a href='#' data-role='button' data-mini='true' data-corners='true' data-icon='plus' data-iconpos='bottom'></a>" +
						"</div>" +
						"<div class='ui-block-c'>" +
							"<a href='#' data-role='button' data-mini='true' data-corners='true' data-icon='plus' data-iconpos='bottom'></a>" +
						"</div>" +
					"</fieldset>" +
					"<div class='ui-grid-b inputs'>" +
						"<div class='ui-block-a'>" +
							"<input data-wrapper-class='pad_buttons' class='t' type='number' min='0' max='250' value='" + OSApp.Utils.formatNumber( options.t, { useGrouping: false } ) + "'>" +
						"</div>" +
						"<div class='ui-block-b'>" +
							"<input data-wrapper-class='pad_buttons' class='r' type='number'  min='0' max='250' value='" + OSApp.Utils.formatNumber( options.r, { useGrouping: false } ) + "'>" +
						"</div>" +
						"<div class='ui-block-c'>" +
							"<input data-wrapper-class='pad_buttons' class='h' type='number'  min='0' max='250' value='" + OSApp.Utils.formatNumber( options.h, { useGrouping: false } ) + "'>" +
						"</div>" +
					"</div>" +
					"<fieldset class='ui-grid-b decr'>" +
						"<div class='ui-block-a'>" +
							"<a href='#' data-role='button' data-mini='true' data-corners='true' data-icon='minus' data-iconpos='bottom'></a>" +
						"</div>" +
						"<div class='ui-block-b'>" +
							"<a href='#' data-role='button' data-mini='true' data-corners='true' data-icon='minus' data-iconpos='bottom'></a>" +
						"</div>" +
						"<div class='ui-block-c'>" +
							"<a href='#' data-role='button' data-mini='true' data-corners='true' data-icon='minus' data-iconpos='bottom'></a>" +
						"</div>" +
					"</fieldset>" +
				"</span>" +
				"<button class='submit' data-theme='b'>" + OSApp.Language._( "Submit" ) + "</button>" +
			"</div>" +
		"</div>" ),
		changeValue = function( pos, dir ) {
			var input = popup.find( ".inputs input" ).eq( pos ),
				val = Math.round( OSApp.Utils.parseNumber( input.val() ) );

			if ( ( dir === -1 && val === 0 ) || ( dir === 1 && val === 250 ) ) {
				return;
			}

			input.val( val + dir );
		};

	popup.find( ".submit" ).on( "click", function() {
		var options = {
			h: Math.round( OSApp.Utils.parseNumber( popup.find( ".h" ).val() ) ),
			t: Math.round( OSApp.Utils.parseNumber( popup.find( ".t" ).val() ) ),
			r: Math.round( OSApp.Utils.parseNumber( popup.find( ".r" ).val() ) )
		};

		if ( hasBaseline ) {
			$.extend( options, {
				bh: Math.round( OSApp.Utils.parseNumber( popup.find( ".bh" ).val() ) ),
				bt: OSApp.Utils.parseNumber( popup.find( ".bt" ).val() ),
				br: OSApp.Utils.parseNumber( popup.find( ".br" ).val() )
			} );

			// OSPi stores in imperial so onvert metric at higher precision so we dont lose accuracy
			if ( OSApp.currentDevice.isMetric ) {
				options.bt = Math.round( ( options.bt * 9 / 5 + 32 ) * 100 ) / 100;
				options.br = Math.round( ( options.br / 25.4 ) * 1000 ) / 1000;
			}
		}

		if ( button ) {
			button.value = OSApp.Utils.escapeJSON( options );
		}

		callback();

		popup.popup( "close" );
		return false;
	} );

	popup.on( "focus", "input[type='number'], input[inputmode='decimal']", function() {
		this.select();
	} ).on( "blur", "input[type='number'], input[inputmode='decimal']", function() {

		// Generic min/max checker for Temp/Rain/Hum baseline as well as 0-100%.
		// Read min/max via attributes so it also works on the text-typed decimal
		// fields (this.min/this.max are only reflected for type=number).
		var min = parseFloat( this.getAttribute( "min" ) ),
			max = parseFloat( this.getAttribute( "max" ) ),
			value = OSApp.Utils.parseNumber( this.value );

		if ( isNaN( value ) ) {
			value = 0;
		}
		if ( value < min || value > max ) {
			value = value < min ? min : max;
		}
		this.value = OSApp.Utils.formatNumber( value, { useGrouping: false } );
	} );

	OSApp.UIDom.holdButton( popup.find( ".incr" ).children(), function( e ) {
		var pos = $( e.currentTarget ).index();
		changeValue( pos, 1 );
		return false;
	} );

	OSApp.UIDom.holdButton( popup.find( ".decr" ).children(), function( e ) {
		var pos = $( e.currentTarget ).index();
		changeValue( pos, -1 );
		return false;
	} );

	$( "#adjustmentOptions" ).remove();

	popup.css( "max-width", "380px" );

	OSApp.UIDom.openPopup( popup, { positionTo: "window" } );
};

OSApp.Weather.showAutoRainDelayAdjustmentOptions = function( button, callback ) {
	callback = callback || function() {};
	$( ".ui-popup-active" ).find( "[data-role='popup']" ).popup( "close" );

	var options = $.extend( {}, OSApp.Weather.getDefaultAdjustmentOptions( 2 ), OSApp.Utils.unescapeJSON( button.value ) );

	var content = "<div data-role='popup' data-theme='a' id='adjustmentOptions'>" +
			"<div data-role='header' data-theme='b'>" +
				"<h1>" + OSApp.Language._( "Weather Adjustment Options" ) + "</h1>" +
			"</div>" +
			"<div class='ui-content'>" +
				"<p class='rain-desc center smaller'>" +
					OSApp.Language._( "If the current weather condition reports rain, a rain delay is automatically issued using the duration below." ) +
				"</p>" +
				"<label class='center' for='delay_duration'>" + OSApp.Language._( "Delay Duration (hours)" ) + "</label>" +
				"<div class='input_with_buttons'>" +
					"<button id='decr1' class='decr ui-btn ui-btn-icon-notext ui-icon-carat-l btn-no-border'></button>" +
					"<input id='delay_duration' type='number' pattern='[0-9]*' value='" + OSApp.Utils.formatNumber( options.d, { useGrouping: false } ) + "'>" +
					"<button id='incr1' class='incr ui-btn ui-btn-icon-notext ui-icon-carat-r btn-no-border'></button>" +
				"</div>" +
			 "<button class='submit' data-theme='b'>" + OSApp.Language._( "Submit" ) + "</button>" +
			"</div>" +
		"</div>";

	var popup = $( content );

	OSApp.UIDom.holdButton( popup.find( "#incr1" ), function() {
		const input  = popup.find("#delay_duration"),
			value = Math.round( OSApp.Utils.parseNumber( input.val() ) ) + 1;
		if (value > 8760) return;
		input.val( value );
		return false;
	} );
	OSApp.UIDom.holdButton( popup.find( "#decr1" ), function() {
		const input  = popup.find("#delay_duration"),
			value = Math.round( OSApp.Utils.parseNumber( input.val() ) ) - 1;
		if (value < 0) return;
		input.val( value );
		return false;
	} );

	popup.find( ".submit" ).on( "click", function() {
		options = { d: Math.round( OSApp.Utils.parseNumber( popup.find( "#delay_duration" ).val() ) ) };

		if ( button ) {
			button.value = OSApp.Utils.escapeJSON( options );
		}

		callback();

		popup.popup( "close" );
		return false;
	} );

	popup.on( "focus", "input[type='number']", function() {
		this.select();
	} ).on( "blur", "input[type='number']", function() {
		var value = OSApp.Utils.parseNumber( this.value );
		if ( isNaN( value ) || value < 0 ) {
			value = 0;
		}
		this.value = OSApp.Utils.formatNumber( value, { useGrouping: false } );
	} );

	$( "#adjustmentOptions" ).remove();

	popup.css( "max-width", "380px" );

	OSApp.UIDom.openPopup( popup, { positionTo: "window" } );
};

OSApp.Weather.showMonthlyAdjustmentOptions = function( button, callback ) {
	callback = callback || function() {};
	$( ".ui-popup-active" ).find( "[data-role='popup']" ).popup( "close" );

	var options = $.extend( {}, OSApp.Weather.getDefaultAdjustmentOptions( 4 ), OSApp.Utils.unescapeJSON( button.value ) );

	var popup = $( "<div data-role='popup' data-theme='a' id='adjustmentOptions'>" +
			"<div data-role='header' data-theme='b'>" +
				"<h1>" + OSApp.Language._( "Weather Adjustment Options" ) + "</h1>" +
			"</div>" +
			"<div class='ui-content'>" +
				"<p class='rain-desc center smaller'>" +
					OSApp.Language._( "Input Monthly Watering Percentage Values" ) +
				"</p>" +
				"<div class='ui-grid-c'>" +
					"<div class='ui-block-a'>" +
						"<label class='center'>" +
							OSApp.Language._( "Jan" )  +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='sc0' type='number' min=0 max=250 value='" + OSApp.Utils.formatNumber( options.scales[ 0 ], { useGrouping: false } ) + "'>" +
					"</div>" +
					"<div class='ui-block-b'>" +
						"<label class='center'>" +
							OSApp.Language._( "Feb" ) +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='sc1' type='number' min=0 max=250 value='" + OSApp.Utils.formatNumber( options.scales[ 1 ], { useGrouping: false } ) + "'>" +
					"</div>" +
					"<div class='ui-block-c'>" +
						"<label class='center'>" +
							OSApp.Language._( "Mar" ) +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='sc2' type='number' min=0 max=250 value='" + OSApp.Utils.formatNumber( options.scales[ 2 ], { useGrouping: false } ) + "'>" +
					"</div>" +
					"<div class='ui-block-d'>" +
						"<label class='center'>" +
							OSApp.Language._( "Apr" ) +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='sc3' type='number' min=0 max=250 value='" + OSApp.Utils.formatNumber( options.scales[ 3 ], { useGrouping: false } ) + "'>" +
					"</div>" +
				"</div>" +
				"<div class='ui-grid-c'>" +
					"<div class='ui-block-a'>" +
						"<label class='center'>" +
							OSApp.Language._( "May" )  +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='sc4' type='number' min=0 max=250 value='" + OSApp.Utils.formatNumber( options.scales[ 4 ], { useGrouping: false } ) + "'>" +
					"</div>" +
					"<div class='ui-block-b'>" +
						"<label class='center'>" +
							OSApp.Language._( "Jun" ) +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='sc5' type='number' min=0 max=250 value='" + OSApp.Utils.formatNumber( options.scales[ 5 ], { useGrouping: false } ) + "'>" +
					"</div>" +
					"<div class='ui-block-c'>" +
						"<label class='center'>" +
							OSApp.Language._( "Jul" ) +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='sc6' type='number' min=0 max=250 value='" + OSApp.Utils.formatNumber( options.scales[ 6 ], { useGrouping: false } ) + "'>" +
					"</div>" +
					"<div class='ui-block-d'>" +
						"<label class='center'>" +
							OSApp.Language._( "Aug" ) +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='sc7' type='number' min=0 max=250 value='" + OSApp.Utils.formatNumber( options.scales[ 7 ], { useGrouping: false } ) + "'>" +
					"</div>" +
				"</div>" +
				"<div class='ui-grid-c'>" +
					"<div class='ui-block-a'>" +
						"<label class='center'>" +
							OSApp.Language._( "Sep" )  +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='sc8' type='number' min=0 max=250 value='" + OSApp.Utils.formatNumber( options.scales[ 8 ], { useGrouping: false } ) + "'>" +
					"</div>" +
					"<div class='ui-block-b'>" +
						"<label class='center'>" +
							OSApp.Language._( "Oct" ) +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='sc9' type='number' min=0 max=250 value='" + OSApp.Utils.formatNumber( options.scales[ 9 ], { useGrouping: false } ) + "'>" +
					"</div>" +
					"<div class='ui-block-c'>" +
						"<label class='center'>" +
							OSApp.Language._( "Nov" ) +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='sc10' type='number' min=0 max=250 value='" + OSApp.Utils.formatNumber( options.scales[ 10 ], { useGrouping: false } ) + "'>" +
					"</div>" +
					"<div class='ui-block-d'>" +
						"<label class='center'>" +
							OSApp.Language._( "Dec" ) +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='sc11' type='number' min=0 max=250 value='" + OSApp.Utils.formatNumber( options.scales[ 11 ], { useGrouping: false } ) + "'>" +
					"</div>" +
				"</div>" +
				"<button class='submit' data-theme='b'>" + OSApp.Language._( "Submit" ) + "</button>" +
			"</div>" +
		"</div>" );

	popup.find( ".submit" ).on( "click", function() {
		var _scales = [];
		for ( var i = 0; i < 12; i++ ) {
			_scales[ i ] = Math.round( OSApp.Utils.parseNumber( popup.find( ".sc" + i ).val() ) );
			if ( _scales[ i ] < 0 ) { _scales[ i ] = 0; }
			if ( _scales[ i ] > 250 ) { _scales[ i ] = 250; }
		}
		options = { scales: _scales };
		if ( button ) {
			button.value = OSApp.Utils.escapeJSON( options );
		}

		callback();

		popup.popup( "close" );
		return false;
	} );

	popup.on( "focus", "input[type='number']", function() {
		this.select();
	} ).on( "blur", "input[type='number']", function() {
		var value = OSApp.Utils.parseNumber( this.value );
		if ( isNaN( value ) || value < 0 ) {
			value = 0;
		}
		this.value = OSApp.Utils.formatNumber( value, { useGrouping: false } );
	} );

	$( "#adjustmentOptions" ).remove();

	popup.css( "max-width", "380px" );

	OSApp.UIDom.openPopup( popup, { positionTo: "window" } );
};

OSApp.Weather.formatTemp = function( temp ) {
	if ( OSApp.currentDevice.isMetric ) {
		temp = Math.round( ( temp - 32 ) * ( 5 / 9 ) * 10 ) / 10 + " &#176;C";
	} else {
		temp = Math.round( temp * 10 ) / 10 + " &#176;F";
	}
	return temp;
};

OSApp.Weather.formatPrecip = function( precip ) {
	if ( OSApp.currentDevice.isMetric ) {
		precip = Math.round( precip * 25.4 * 10 ) / 10 + " mm";
	} else {
		precip = Math.round( precip * 100 ) / 100 + " in";
	}
	return precip;
};

OSApp.Weather.formatHumidity = function( humidity ) {
	return Math.round( humidity ) + " %";
};

OSApp.Weather.formatSpeed = function( speed ) {
	if ( OSApp.currentDevice.isMetric ) {
		speed = Math.round( speed * 1.6 * 10 ) / 10 + " km/h";
	} else {
		speed = Math.round( speed * 10 ) / 10 + " mph";
	}
	return speed;
};

// Validates a Weather Underground location to verify it contains the data needed for Weather Adjustments
OSApp.Weather.validateWULocation = function( location, callback ) {
	callback = callback || function() {};
	if ( !OSApp.currentSession.controller.settings.wto || typeof OSApp.currentSession.controller.settings.wto.key !== "string" || OSApp.currentSession.controller.settings.wto.key === "" ) {
		callback( false );
	}

	$.ajax( {
		url: "https://api.weather.com/v2/pws/observations/hourly/7day?stationId=" + location + "&format=json&units=e&apiKey=" + OSApp.currentSession.controller.settings.wto.key,
		cache: true
	} ).done( function( data ) {
		if ( !data || data.errors ) {
			callback( false );
			return;
		}

		callback( true );
	} ).fail( function() {
		callback( false );
	} );
};

// Looks up a Weather Underground PWS station and returns its coordinates
// ( { lat, lon } ) via the callback, false if invalid, or true if the station
// exists but exposes no coordinates.
OSApp.Weather.getWUStationLocation = function( station, key, callback ) {
	callback = callback || function() {};

	if ( typeof key !== "string" || key === "" || typeof station !== "string" || station === "" ) {
		callback( false );
		return;
	}

	$.ajax( {
		url: "https://api.weather.com/v2/pws/observations/current?stationId=" + encodeURIComponent( station ) +
			"&format=json&units=e&apiKey=" + encodeURIComponent( key ),
		cache: true
	} ).done( function( data ) {
		if ( !data || data.errors || !Array.isArray( data.observations ) || data.observations.length === 0 ) {
			callback( false );
			return;
		}

		var observation = data.observations[ 0 ];

		if ( typeof observation.lat === "number" && typeof observation.lon === "number" ) {
			callback( { lat: observation.lat, lon: observation.lon } );
		} else {
			callback( true );
		}
	} ).fail( function() {
		callback( false );
	} );
};

OSApp.Weather.showEToAdjustmentOptions = function( button, callback ) {
	callback = callback || function() {};
	$( ".ui-popup-active" ).find( "[data-role='popup']" ).popup( "close" );

	// Elevation and baseline ETo for ETo adjustment.
	var options = $.extend( {}, OSApp.Weather.getDefaultAdjustmentOptions( 3 ),
		OSApp.Utils.unescapeJSON( button.value )
	);

	if ( OSApp.currentDevice.isMetric ) {
		options.baseETo = Math.round( options.baseETo * 25.4 * 100 ) / 100;
		options.elevation = Math.round( options.elevation / 3.28 );
	}

	var popup = $( "<div data-role='popup' data-theme='a' id='adjustmentOptions'>" +
			"<div data-role='header' data-theme='b'>" +
				"<h1>" + OSApp.Language._( "Weather Adjustment Options" ) + "</h1>" +
			"</div>" +
			"<div class='ui-content'>" +
				"<p class='rain-desc center smaller'>" +
					OSApp.Language._( "Set the baseline potential evapotranspiration (ETo) and elevation for your location. " ) +
					OSApp.Language._( "The ETo adjustment method will adjust the watering duration based on the difference between the baseline ETo and the current ETo." ) +
				"</p>" +
				"<div class='ui-grid-a'>" +
					"<div class='ui-block-a'>" +
						"<label class='center'>" +
							OSApp.Language._( "Baseline ETo" ) + ( OSApp.currentDevice.isMetric ? " (mm" : "(in" ) + "/day)" +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='baseline-ETo' type='text' inputmode='decimal' min='0' " + ( OSApp.currentDevice.isMetric ? "max='25' step='0.01'" : "max='1' step='0.01'" ) + " value='" + OSApp.Utils.formatNumber( options.baseETo, { useGrouping: false } ) + "'>" +
					"</div>" +
					"<div class='ui-block-b'>" +
						"<label class='center'>" +
							OSApp.Language._( "Elevation" ) + ( OSApp.currentDevice.isMetric ? " (m)" : " (ft)" ) +
						"</label>" +
						"<input data-wrapper-class='pad_buttons' class='elevation' type='number' step='1' " + ( OSApp.currentDevice.isMetric ? "min='-400' max='9000'" : "min='-1400' max='30000'" ) + " value='" + options.elevation + "'>" +
					"</div>" +
				"</div>" +
				"<button class='detect-baseline-eto'>" + OSApp.Language._( "Detect baseline ETo" ) + "</button>" +
				"<button class='submit' data-theme='b'>" + OSApp.Language._( "Submit" ) + "</button>" +
			"</div>" +
		"</div>"
	);

	popup.find( ".submit" ).on( "click", function() {
		options = {
			baseETo: OSApp.Utils.parseNumber( popup.find( ".baseline-ETo" ).val() ),
			elevation: Math.round( OSApp.Utils.parseNumber( popup.find( ".elevation" ).val() ) )
		};

		// Convert to imperial before storing.
		if ( OSApp.currentDevice.isMetric ) {
			options.baseETo = Math.round( options.baseETo / 25.4 * 100 ) / 100;
			options.elevation = Math.round( options.elevation * 3.28 );
		}

		if ( button ) {
			button.value = OSApp.Utils.escapeJSON( options );
		}

		callback();

		popup.popup( "close" );
		return false;
	} );

	popup.find( ".detect-baseline-eto" ).on( "click", function() {

		// Backup button contents so it can be restored after the request is completed.
		var buttonContents = $( ".detect-baseline-eto" ).html();

		OSApp.UIDom.showLoading( ".detect-baseline-eto" );

		$.ajax( {
			url: OSApp.currentSession.weatherServerUrl + "/baselineETo?loc=" + encodeURIComponent( OSApp.currentSession.controller.settings.loc ),
			contentType: "application/json; charset=utf-8",
			success: function( data ) {

				var baselineETo = data.eto;

				// Convert to metric if necessary.
				if ( OSApp.currentDevice.isMetric ) {
					baselineETo = Math.round( baselineETo * 25.4 * 100 ) / 100;
				}

				var baselineEToDisplay = OSApp.Utils.formatNumber( baselineETo, { useGrouping: false } );

				$( ".baseline-ETo" ).val( baselineEToDisplay );

				window.alert( OSApp.Language._( "Detected baseline ETo for configured location is" ) + " " + baselineEToDisplay + ( OSApp.currentDevice.isMetric ? "mm" : "in" ) + "/day" );
			},
			error: function( xhr, errorType ) {

				// Use the response body for HTTP errors and the error type for JQuery errors.
				var errorMessage = OSApp.Language._( "Unable to detect baseline ETo" ) + ": " +
					( xhr.status ? xhr.responseText + "(" + xhr.status + ")" : errorType );
				window.alert( errorMessage );
				window.console.error( errorMessage );
			},
			complete: function( ) {
				$( ".detect-baseline-eto" ).html( buttonContents );
			}
		} );

		return false;
	} );

	popup.on( "focus", "input[type='number'], input[inputmode='decimal']", function() {
		this.select();
	} ).on( "blur", "input[type='number'], input[inputmode='decimal']", function() {

		// Generic min/max checker for each option. Read min/max via attributes so
		// it also works on the text-typed decimal fields (this.min/this.max are
		// only reflected for type=number).
		var min = parseFloat( this.getAttribute( "min" ) ),
			max = parseFloat( this.getAttribute( "max" ) ),
			value = OSApp.Utils.parseNumber( this.value );

		if ( isNaN( value ) ) {
			value = 0;
		}
		if ( value < min || value > max ) {
			value = value < min ? min : max;
		}
		this.value = OSApp.Utils.formatNumber( value, { useGrouping: false } );
	} );

	$( "#adjustmentOptions" ).remove();

	popup.css( "max-width", "380px" );

	OSApp.UIDom.openPopup( popup, { positionTo: "window" } );
};

OSApp.Weather.hideWeather = function() {
	$( "#weather" ).empty().parents( ".info-card" ).addClass( "noweather" );
};

OSApp.Weather.finishWeatherUpdate = function() {
	OSApp.Weather.updateWeatherBox();
	$.mobile.document.trigger( "weatherUpdateComplete" );
};

OSApp.Weather.updateWeather = function() {
	if ( !OSApp.Utils.isSessionValid() ) {
		console.log("*** updateWeather aborted due to invalid session");
		return;
	}

	var now = new Date().getTime(),
		previousWeather = OSApp.currentSession.weather;

	if ( OSApp.currentSession.weather && OSApp.currentSession.weather.providedLocation === OSApp.currentSession.controller.settings.loc && now - OSApp.currentSession.weather.lastUpdated < 60 * 60 * 1000 ) {
		OSApp.Weather.finishWeatherUpdate();
		return;
	} else {
		var storedData = OSApp.Storage.getItemSync( "weatherData" );
		if ( storedData ) {
			try {
				var weatherData = JSON.parse( storedData );
				if ( weatherData.providedLocation === OSApp.currentSession.controller.settings.loc && now - weatherData.lastUpdated < 60 * 60 * 1000 ) {
					OSApp.currentSession.weather = weatherData;
					OSApp.Weather.finishWeatherUpdate();
					return;
				}
				//eslint-disable-next-line
			} catch ( err ) {}
		}
	}

	if ( OSApp.currentSession.controller.settings.loc === "" ) {
		OSApp.currentSession.weather = undefined;
		OSApp.Weather.hideWeather();
		return;
	}

	OSApp.UIDom.showLoading( "#weather" );

	const provider = OSApp.currentSession.controller.settings.wto?.provider;
	const key = OSApp.currentSession.controller.settings.wto?.key;
	const pws = OSApp.currentSession.controller.settings.wto?.pws;

	var baseUrl = OSApp.currentSession.weatherServerUrl + "/weatherData?loc=" +
	encodeURIComponent( OSApp.currentSession.controller.settings.loc );

	var usedProvider = false;

	// Only send provider-specific wto if the provider has the required credentials;
	// WU needs a key – without one, fall back to the default provider (Apple Weather)
	if ( provider && !( provider === "WU" && !key ) ){
		usedProvider = true;
	}

	var fetchWeather = function( withProvider ) {
		var url = baseUrl;
		if ( withProvider && provider ) {
			var wto = { provider: provider };
			if ( key ) {
				wto.key = key;
				if ( provider === "WU" ) {
					wto.pws = pws;
				}
			}
			url += "&wto=" + encodeURIComponent( JSON.stringify( wto ) );
		}

		$.ajax( {
			url: url,
			timeout: 10000,
			dataType: "json",
			success: function( data ) {

				// Hide the weather if no data is returned or response is incomplete
				if ( typeof data !== "object" || typeof data.temp === "undefined" || !data.icon ) {

					// Provider returned incomplete data – retry without provider (Apple Weather fallback)
					if ( withProvider ) {
						fetchWeather( false );
						return;
					}

					if ( previousWeather ) {
						OSApp.currentSession.weather = previousWeather;
						OSApp.Weather.finishWeatherUpdate();
					} else {
						OSApp.Weather.hideWeather();
					}
					return;
				}

				OSApp.currentSession.coordinates = data.location;

				OSApp.currentSession.weather = data;
				data.lastUpdated = new Date().getTime();
				data.providedLocation = OSApp.currentSession.controller.settings.loc;
				OSApp.Storage.setItemSync( "weatherData", JSON.stringify( data ) );
				OSApp.Weather.finishWeatherUpdate();
			},
			error: function() {

				// Provider request failed (e.g. non-JSON response) – retry without provider
				if ( withProvider ) {
					fetchWeather( false );
					return;
				}

				// Final fallback: restore previous weather data if available
				if ( previousWeather ) {
					OSApp.currentSession.weather = previousWeather;
					OSApp.Weather.finishWeatherUpdate();
				} else {
					OSApp.Weather.hideWeather();
				}
			}
		} );
	};

	fetchWeather( usedProvider );
};

OSApp.Weather.checkURLandUpdateWeather = function() {
	var finish = function( wsp ) {
		if ( wsp ) {
			if ( /^https?:\/\//i.test(wsp) ) { // If a scheme is already present, honor it.
				OSApp.currentSession.weatherServerUrl = wsp.replace(/\/+$/, "");
			} else { // Default to HTTPS for custom WSP.to be consistent with firmware
				OSApp.currentSession.weatherServerUrl = ("https://" + wsp).replace(/\/+$/, "");
			}
		} else {
			OSApp.currentSession.weatherServerUrl = OSApp.Constants.weather.DEFAULT_WEATHER_SERVER_URL;
		}
		OSApp.Weather.updateWeather();
	};

	if ( OSApp.currentSession.controller?.settings?.wsp ) {
		if ( OSApp.currentSession.controller.settings.wsp === "weather.opensprinkler.com" ) {
			finish();
			return;
		}

		finish( OSApp.currentSession.controller?.settings?.wsp );
		return;
	}

	return $.get( OSApp.currentSession.prefix + OSApp.currentSession.ip + "/su" ).then( function( reply ) {
		var wsp = reply.match( /value="([\w|:|/|.]+)" name=wsp/ );
		finish( wsp ? wsp[ 1 ] : undefined );
	} );
};

OSApp.Weather.updateWeatherBox = function() {
	if (!OSApp.currentSession.weather || !OSApp.currentSession.controller.settings) {
		// Exit early if we don't have weather data or controller settings
		return;
	}

	$( "#weather" )
		.html(
			/*( OSApp.currentSession.controller.settings.rd ? "<div class='rain-delay blue'><span class='icon ui-icon-alert'></span>Rain Delay<span class='time'>" + OSApp.Dates.dateToString( new Date( OSApp.currentSession.controller.settings.rdst * 1000 ), undefined, true ) + "</span></div>" : "" ) +*/
			"<div title='" + OSApp.currentSession.weather.description + "' class='wicon'><img src='https://openweathermap.org/img/w/" + OSApp.currentSession.weather.icon + ".png'></div>" +
			"<div class='inline tight'>" + OSApp.Weather.formatTemp( OSApp.currentSession.weather.temp ) + "</div><br><div class='inline location tight'>" + OSApp.Language._( "Current Weather" ) + "</div>" +
			( typeof OSApp.currentSession.weather.alert === "object" ? "<div><button class='tight help-icon btn-no-border ui-btn ui-icon-alert ui-btn-icon-notext ui-corner-all'></button>" + OSApp.currentSession.weather.alert.type + "</div>" : "" ) )
		.off( "click" ).on( "click", function( ) {
			/*var target = $( event.target );
			if ( target.hasClass( "rain-delay" ) || target.parents( ".rain-delay" ).length ) {
				OSApp.UIDom.areYouSure( OSApp.Language._( "Do you want to turn off rain delay?" ), "", function() {
					OSApp.UIDom.showLoading( "#weather" );
					OSApp.Firmware.sendToOS( "/cv?pw=&rd=0" ).done( function() {
						OSApp.Sites.updateController( OSApp.Weather.updateWeather );
					} );
				} );
			} else {*/
			OSApp.UIDom.changePage( "#forecast" );
			return false;
		} )
		.parents( ".info-card" ).removeClass( "noweather" );
};

OSApp.Weather.showForecast = function() {
	var page = $( "<div data-role='page' id='forecast'>" +
			"<div class='ui-content' role='main'>" +
				"<ul data-role='listview' data-inset='true'>" +
					OSApp.Weather.makeForecast() +
				"</ul>" +
				OSApp.Weather.makeAttribution( OSApp.currentSession.controller.settings.wto?.provider || OSApp.currentSession.weather.wp || OSApp.currentSession.weather.weatherProvider ) +
			"</div>" +
		"</div>" );

	OSApp.UIDom.changeHeader( {
		title: OSApp.Language._( "Forecast" ),
		leftBtn: {
			icon: "carat-l",
			text: OSApp.Language._( "Back" ),
			class: "ui-toolbar-back-btn",
			on: OSApp.UIDom.goBack
		},
		rightBtn: {
			icon: "refresh",
			text: OSApp.Language._( "Refresh" ),
			on: function() {
				$.mobile.loading( "show" );
				$.mobile.document.one( "weatherUpdateComplete", function() {
					$.mobile.loading( "hide" );
				} );
				OSApp.Weather.updateWeather();
			}
		}
	} );

	page.one( "pagehide", function() {
		page.remove();
	} );

	page.find( ".alert" ).on( "click", function() {
		OSApp.UIDom.openPopup( $( "<div data-role='popup' data-theme='a'>" +
				"<div data-role='header' data-theme='b'>" +
					"<h1>" + OSApp.currentSession.weather.alert.name + "</h1>" +
				"</div>" +
				"<div class='ui-content'>" +
					"<span style='white-space: pre-wrap'>" + $.trim( OSApp.currentSession.weather.alert.message ) + "</span>" +
				"</div>" +
			"</div>" ) );
	} );

	$( "#forecast" ).remove();
	$.mobile.pageContainer.append( page );
};

OSApp.Weather.makeForecast = function() {
	var list = "",
		sunrise = OSApp.currentSession.controller.settings.sunrise ? OSApp.currentSession.controller.settings.sunrise : OSApp.Weather.getSunTimes()[ 0 ],
		sunset = OSApp.currentSession.controller.settings.sunset ? OSApp.currentSession.controller.settings.sunset : OSApp.Weather.getSunTimes()[ 1 ],
		i, date, times;

	var weekdays = [ "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat" ];

	list += "<li data-icon='false' class='center'>" +
		"<div>" + OSApp.Language._( "Now" ) + "</div><br>" +
		"<div title='" + OSApp.currentSession.weather.description + "' class='wicon'><img src='https://openweathermap.org/img/w/" + OSApp.currentSession.weather.icon + ".png'></div>" +
		"<span>" + OSApp.Weather.formatTemp( OSApp.currentSession.weather.temp ) + "</span><br>" +
		"<span>" + OSApp.Language._( "Sunrise" ) + "</span><span>: " + OSApp.Utils.pad( parseInt( sunrise / 60 ) % 24 ) + ":" + OSApp.Utils.pad( sunrise % 60 ) + "</span> " +
		"<span>" + OSApp.Language._( "Sunset" ) + "</span><span>: " + OSApp.Utils.pad( parseInt( sunset / 60 ) % 24 ) + ":" + OSApp.Utils.pad( sunset % 60 ) + "</span><br>" +
		"<span>" + OSApp.Language._( "Forecasted Rain" ) + "</span><span>: " + OSApp.Weather.formatPrecip( OSApp.currentSession.weather.precip ) + "</span>" +
		"</li>";

	for ( i = 1; i < OSApp.currentSession.weather.forecast.length; i++ ) {
		date = new Date( OSApp.currentSession.weather.forecast[ i ].date * 1000 );
		times = OSApp.Weather.getSunTimes( date );

		sunrise = times[ 0 ];
		sunset = times[ 1 ];

		list += "<li data-icon='false' class='center'>" +
				"<div>" + date.toLocaleDateString(undefined, {month:"short", day:"numeric", year:"numeric"}) + "</div><br>" +
				"<div title='" + OSApp.currentSession.weather.forecast[ i ].description + "' class='wicon'><img src='https://openweathermap.org/img/w/" + OSApp.currentSession.weather.forecast[ i ].icon + ".png'></div>" +
				"<span>" + OSApp.Language._( weekdays[ date.getDay() ] ) + "</span><br>" +
				"<span>" + OSApp.Language._( "Low" ) + "</span><span>: " + OSApp.Weather.formatTemp( OSApp.currentSession.weather.forecast[ i ].temp_min ) + "  </span>" +
				"<span>" + OSApp.Language._( "High" ) + "</span><span>: " + OSApp.Weather.formatTemp( OSApp.currentSession.weather.forecast[ i ].temp_max ) + "</span><br>" +
				"<span>" + OSApp.Language._( "Sunrise" ) + "</span><span>: " + OSApp.Utils.pad( parseInt( sunrise / 60 ) % 24 ) + ":" + OSApp.Utils.pad( sunrise % 60 ) + "</span> " +
				"<span>" + OSApp.Language._( "Sunset" ) + "</span><span>: " + OSApp.Utils.pad( parseInt( sunset / 60 ) % 24 ) + ":" + OSApp.Utils.pad( sunset % 60 ) + "</span><br>";
				if ( typeof OSApp.currentSession.weather.forecast[ i ].precip !== "undefined") {
					list += "<span>" + OSApp.Language._( "Forecasted Rain" ) + "</span><span>: " + OSApp.Weather.formatPrecip( OSApp.currentSession.weather.forecast[ i ].precip ) + "</span>";
				}
		list += "</li>";
	}

	return list;
};

OSApp.Weather.makeAttribution = function( provider ) {
	if ( typeof provider !== "string" ) { return ""; }

	var attrib = "<div class='weatherAttribution'>";
	switch ( provider ) {
		case "Apple":
			attrib += OSApp.Language._( "Powered by Apple" );
			break;
		case "DarkSky":
		case "DS":
			attrib += "<a href='https://darksky.net/poweredby/' target='_blank'>" + OSApp.Language._( "Powered by Dark Sky" ) + "</a>";
			break;
		case "OWM":
			attrib += "<a href='https://openweathermap.org/' target='_blank'>" + OSApp.Language._( "Powered by OpenWeather" ) + "</a>";
			break;
		case "DWD":
			attrib += "<a href='https://brightsky.dev/' target='_blank'>" + OSApp.Language._( "Powered by Bright Sky+DWD" ) + "</a>";
			break;
		case "OpenMeteo":
		case "OM":
			attrib += "<a href='https://open-meteo.com/' target='_blank'>" + OSApp.Language._( "Powered by Open Meteo" ) + "</a>";
			break;
		case "WUnderground":
		case "WU":
			attrib += "<a href='https://wunderground.com/' target='_blank'>" + OSApp.Language._( "Powered by Weather Underground" ) + "</a>";
			break;
		case "PirateWeather":
		case "PW":
			attrib += "<a href='https://pirateweather.net/' target='_blank'>" + OSApp.Language._("Powered by PirateWeather" ) + "</a";
			break;
		case "AccuWeather":
		case "AW":
			attrib += "<a href='https://www.accuweather.com/' target='_blank'>" + OSApp.Language._("Powered by AccuWeather" ) + "</a";
			break;
		case "local":
			attrib += OSApp.Language._( "Powered by your Local PWS" );
			break;
		case "Manual":
			attrib += OSApp.Language._( "Using manual weather adjustment" );
			break;
		default:
			attrib += OSApp.Language._( "Unrecognised weather provider" );
			break;
	}
	return attrib + "</div>";
};

OSApp.Weather.getSunTimes = function( date ) {
	date = date || new Date( OSApp.currentSession.controller.settings.devt * 1000 );

	var times = SunCalc.getTimes( date, OSApp.currentSession.coordinates[ 0 ], OSApp.currentSession.coordinates[ 1 ] ),
		sunrise = times.sunrise,
		sunset = times.sunset,
		tzOffset = OSApp.Dates.getTimezoneOffsetOS();

	sunrise.setUTCMinutes( sunrise.getUTCMinutes() + tzOffset );
	sunset.setUTCMinutes( sunset.getUTCMinutes() + tzOffset );

	sunrise = ( sunrise.getUTCHours() * 60 + sunrise.getUTCMinutes() );
	sunset = ( sunset.getUTCHours() * 60 + sunset.getUTCMinutes() );

	return [ sunrise, sunset ];
};

OSApp.Weather.showRainDelay = function() {
	$( ".ui-popup-active" ).find( "[data-role='popup']" ).popup( "close" );

	OSApp.UIDom.showDurationBox( {
		title: OSApp.Language._( "Change Rain Delay" ),
		callback: OSApp.Weather.setRainDelay,
		label: OSApp.Language._( "Duration" ),
		maximum: 31536000,
		granularity: 2,
		incrementalUpdate: false,
		updateOnChange: false,
		helptext:
			OSApp.Language._( "Enable manual rain delay by entering a value into the input below. To turn off a currently enabled rain delay use a value of 0." )
	} );
};

OSApp.Weather.getWeatherProviderById = function( id ) {
	const providers = OSApp.Constants.weather.PROVIDERS;
	if(typeof id === "number"){
		return providers[id];
	}
	for(let provider of providers){
		if(provider.id === id){
			return provider;
		}
	}
	return false;
};

OSApp.Weather.getCurrentWeatherProvider = function() {
	const provider = OSApp.Weather.getWeatherProviderById(OSApp.currentSession.controller.settings.wto.provider);
	if(provider)
		return provider;

	return false;
};

OSApp.Weather.testAPIKey = function( key, provider, callback ) {
	callback = callback || function() {};

	let url;

	switch(provider) {
		case "AW":
			url = "https://dataservice.accuweather.com/locations/v1/cities/geoposition/search?q=42,-75&apikey=" + key;
			break;
		case "PW":
			url = "https://api.pirateweather.net/forecast/" + key + "/42,-75?&exclude=minutely,hourly,daily,alerts";
			break;
		case "OWM":
			url = "https://api.openweathermap.org/data/3.0/onecall?lat=42&lon=-75&exclude=minutely,hourly,daily,alerts&appid=" + key;
			break;
		case "WU":
			url = "https://api.weather.com/v2/pws/observations/current?stationId=KMAHANOV10&format=json&units=m&apiKey=" + key;
			break;
	}

	$.ajax( {
		url: url,
		cache: true
	} ).done( function( data ) {
		if ( data.errors ) {
			callback( false );
			return;
		}
		callback( true );
	} ).fail( function() {
		callback( false );
	} );
};

OSApp.Weather.getWeatherError = function( err ) {
	var errType = Math.floor( err / 10 );

	if ( err in OSApp.Weather.Constants.weatherErrors ) {
		return OSApp.Language._( OSApp.Weather.Constants.weatherErrors[ err ] );
	} else if ( err <= 59 && err >= 10 && errType in OSApp.Weather.Constants.weatherErrors ) {
		return OSApp.Language._( OSApp.Weather.Constants.weatherErrors[ errType ] );
	}

	return OSApp.Language._( "Unrecognised" ) + " (" + err + ")";
};

// Returns a human-readable reason for the weather service status (firmware wtreason).
OSApp.Weather.getWeatherReason = function( reason ) {
	if ( reason in OSApp.Weather.Constants.weatherReasons ) {
		return OSApp.Language._( OSApp.Weather.Constants.weatherReasons[ reason ] );
	}

	return OSApp.Language._( "Unrecognised" ) + " (" + reason + ")";
};

OSApp.Weather.getWeatherStatus = function( status ) {
	if ( status === -5 ) {
		return "<font class='debugWUPending'>" + OSApp.Language._( "Pending" ) + "</font>";
	} else if ( status === -6 ) {
		return "<font class='debugWUStale'>" + OSApp.Language._( "Stale" ) + "</font>";
	} else if ( status < 0 ) {
		return "<font class='debugWUError'>" + OSApp.Language._( "Offline" ) + "</font>";
	} else if ( status > 0 ) {
		return "<font class='debugWUError'>" + OSApp.Language._( "Error" ) + "</font>";
	} else {
		return "<font class='debugWUOK'>" + OSApp.Language._( "Online" ) + "</font>";
	}
};

/** Returns the adjustment method for the corresponding ID, or a list of all methods if no ID is specified. */
OSApp.Weather.getAdjustmentMethod = function( id ) {
    if ( id === undefined ) {

		// FIXME: this is awkward. Refactor callers to use the Weather.Constants.adjustmentMethods array directly so they can apply localization
        return OSApp.Weather.Constants.adjustmentMethods;
    }

	return OSApp.Language._( OSApp.Weather.Constants.adjustmentMethods[ id & ~( 1 << 7 ) ] );
};

// TODO: does getAdjustmentMethod duplicate this logic? if so please refactor one or the other.
OSApp.Weather.getCurrentAdjustmentMethodId = function() {
	return OSApp.currentSession?.controller?.options?.uwt & ~( 1 << 7 );
};

OSApp.Weather.getDefaultAdjustmentOptions = function( id ) {
	id = ( parseInt( id, 10 ) || 0 ) & ~( 1 << 7 );

	switch ( id ) {
		case 1:
			return {
				h: 100,
				t: 100,
				r: 100,
				bh: 30,
				bt: 70,
				br: 0
			};
		case 2:
			return {
				d: 24
			};
		case 3:
			return {
				baseETo: 0,
				elevation: 600
			};
		case 4:
			return {
				scales: [ 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100 ]
			};
		default:
			return {};
	}
};

OSApp.Weather.getRestriction = function( id ) {

	// TODO: refactor these values to Weather.Constants.xxx
	return [ {
				isCurrent: 0,
				name: OSApp.Language._( "None" )
			},
			{
				isCurrent: ( ( OSApp.currentSession.controller.options.uwt >> 7 ) & 1 ) ? true : false,
				name: OSApp.Language._( "California Restriction" )
			} ][ id ];
};

OSApp.Weather.setRestriction = function( id, uwt ) {

	// TODO: refactor this to use Weather.Constants.xxx (see getRestriction)
	uwt = uwt || OSApp.currentSession.controller.options.uwt & ~( 1 << 7 );

	if ( id === 1 ) {
		uwt |= ( 1 << 7 );
	}

	return uwt;
};

OSApp.Weather.setRainDelay = function( delay ) {
	if ( parseInt( delay ) < 0 ) {
		return;
	}

	$.mobile.loading( "show" );
	OSApp.Firmware.sendToOS( "/cv?pw=&rd=" + ( delay / 3600 ) ).done( function() {
		$.mobile.loading( "hide" );
		OSApp.UIDom.showLoading( "#footer-running" );
		OSApp.Status.refreshStatus( OSApp.Weather.updateWeather );
		OSApp.Errors.showError( OSApp.Language._( "Rain delay has been successfully set" ) );
	} );

	return false;
};
