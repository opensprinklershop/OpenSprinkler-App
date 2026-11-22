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
OSApp.SystemDiagnostics = OSApp.SystemDiagnostics || {};

// FIXME: please finish the renaming process of debugWU (css, html, etc)
OSApp.SystemDiagnostics.showDiagnostics = function() {
	OSApp.Firmware.sendToOS("/du?pw=", "json").then( function( status ) {
		var popup = "<div data-role='popup' id='debugWU' class='ui-content ui-page-theme-a'>";
		var scaleRow = undefined;
		if ( typeof OSApp.currentSession.controller.settings.wls !== "undefined" ) {
			var scales = OSApp.currentSession.controller.settings.wls;
			if (scales.length > 5) {
				scaleRow = "[" + scales.slice(0, 5).join(", ") + "<br>" + scales.slice(5).join(", ") + "]";
			} else {
				scaleRow = "[" + scales.join(", ") + "]";
			}
		}

		popup += "<div class='debugWUHeading'>" + OSApp.Language._( "System Status" ) + "</div>" +
				"<table class='debugWUTable'>" +
					( typeof OSApp.currentSession.controller.settings.lupt === "number" ? "<tr><td>" + OSApp.Language._( "Last Reboot" ) + "</td><td>" +
						( OSApp.currentSession.controller.settings.lupt < 1000 ? "--" : OSApp.Dates.dateToString( new Date( OSApp.currentSession.controller.settings.lupt * 1000 ), null, 2 ) ) + "</td></tr>" : "" ) +
					( typeof OSApp.currentSession.controller.settings.lrbtc === "number" ? "<tr><td>" + OSApp.Language._( "Reboot Reason" ) + "</td><td>" + OSApp.Firmware.getRebootReason( OSApp.currentSession.controller.settings.lrbtc ) + "</td></tr>" : "" ) +
					( typeof OSApp.currentSession.controller.settings.eth === "number" ? "<tr><td>" + OSApp.Language._( "Connection" ) + "</td><td>" +
						( OSApp.currentSession.controller.settings.eth === 1 ? OSApp.Language._( "Ethernet (LAN)" ) : OSApp.Language._( "WiFi" ) ) + "</td></tr>" : "" ) +
					( typeof OSApp.currentSession.controller.settings.RSSI === "number" && OSApp.currentSession.controller.settings.eth !== 1 ? "<tr><td>" + OSApp.Language._( "WiFi Strength" ) + "</td><td>" + OSApp.Network.getWiFiRating( OSApp.currentSession.controller.settings.RSSI ) + "</td></tr>" : "" ) +
					( typeof OSApp.currentSession.controller.settings.wterr === "number" ? "<tr><td>" + OSApp.Language._( "Weather Service" ) + "</td><td>" + OSApp.Weather.getWeatherStatus( OSApp.currentSession.controller.settings.wterr ) + "</td></tr>" : "" ) +
					( typeof OSApp.currentSession.controller.settings.wtreason === "number" ? "<tr><td>" + OSApp.Language._( "Weather Reason" ) + "</td><td>" + OSApp.Weather.getWeatherReason( OSApp.currentSession.controller.settings.wtreason ) + "</td></tr>" : "" ) +
				"</table>" +
				"<div class='debugWUHeading'>" + OSApp.Language._( "Watering Level" ) + "</div>" +
				"<table class='debugWUTable'>" +
					( typeof OSApp.currentSession.controller.options.uwt !== "undefined" ? "<tr><td>" + OSApp.Language._( "Method" ) + "</td><td>" + OSApp.Language._( OSApp.Weather.getAdjustmentMethod( OSApp.currentSession.controller.options.uwt ).name ) + "</td></tr>" : "" ) +
					( typeof OSApp.currentSession.controller.options.wl !== "undefined" ? "<tr><td>" + OSApp.Language._( "Watering Level" ) + "</td><td>" + OSApp.currentSession.controller.options.wl + " %</td></tr>" : "" ) +
					( typeof OSApp.currentSession.controller.settings.wls !== "undefined" ? "<tr><td>" + OSApp.Language._( "Multi-Day Levels" ) + "</td><td>" + scaleRow + "</td></tr>" : "" ) +
					( typeof OSApp.currentSession.controller.settings.wtrestr !== "undefined" ? "<tr><td>" + OSApp.Language._( "Weather Restri." ) + "</td><td>" + ( OSApp.currentSession.controller.settings.wtrestr > 0 ? "Active" : "Inactive" ) + "</td></tr>" : "") +
					( typeof OSApp.currentSession.controller.settings.lswc === "number" ? "<tr><td>" + OSApp.Language._( "Last Updated" ) + "</td><td>" +
						( OSApp.currentSession.controller.settings.lswc === 0  ? OSApp.Language._( "Never" ) : OSApp.Dates.humaniseDuration( OSApp.currentSession.controller.settings.devt * 1000, OSApp.currentSession.controller.settings.lswc * 1000 ) ) + "</td></tr>" : "" ) +
				"</table>" +
				"<div class='debugWUHeading'>" + OSApp.Language._( "Weather Service Details" ) + "</div>" +
				"<div class='debugWUScrollable'>" +
				"<table class='debugWUTable'>";

		if ( typeof OSApp.currentSession.controller.settings.wtdata === "object" && Object.keys( OSApp.currentSession.controller.settings.wtdata ).length > 0 ) {
			popup += ( typeof OSApp.currentSession.controller.settings.wtdata.h !== "undefined" ? "<tr><td>" + OSApp.Language._( "Mean Humidity" ) + "</td><td>" + OSApp.Weather.formatHumidity( OSApp.currentSession.controller.settings.wtdata.h ) + "</td></tr>" : "" ) +
				( typeof OSApp.currentSession.controller.settings.wtdata.t !== "undefined" ? "<tr><td>" + OSApp.Language._( "Mean Temp" ) + "</td><td>" + OSApp.Weather.formatTemp( OSApp.currentSession.controller.settings.wtdata.t ) + "</td></tr>" : "" ) +
				( typeof OSApp.currentSession.controller.settings.wtdata.p !== "undefined" ? "<tr><td>" + OSApp.Language._( "Total Rain" ) + "</td><td>" + OSApp.Weather.formatPrecip( OSApp.currentSession.controller.settings.wtdata.p ) + "</td></tr>" : "" ) +
				( typeof OSApp.currentSession.controller.settings.wtdata.eto !== "undefined" ? "<tr><td>" + OSApp.Language._( "ETo" ) + "</td><td>" + OSApp.Weather.formatPrecip( OSApp.currentSession.controller.settings.wtdata.eto ) + "</td></tr>" : "" ) +
				( typeof OSApp.currentSession.controller.settings.wtdata.radiation !== "undefined" ? "<tr><td>" + OSApp.Language._( "Mean Radiation" ) + "</td><td>" + OSApp.currentSession.controller.settings.wtdata.radiation + " kWh/m2</td></tr>" : "" ) +
				( typeof OSApp.currentSession.controller.settings.wtdata.minT !== "undefined" ? "<tr><td>" + OSApp.Language._( "Min Temp" ) + "</td><td>" + OSApp.Weather.formatTemp( OSApp.currentSession.controller.settings.wtdata.minT ) + "</td></tr>" : "" ) +
				( typeof OSApp.currentSession.controller.settings.wtdata.maxT !== "undefined" ? "<tr><td>" + OSApp.Language._( "Max Temp" ) + "</td><td>" + OSApp.Weather.formatTemp( OSApp.currentSession.controller.settings.wtdata.maxT ) + "</td></tr>" : "" ) +
				( typeof OSApp.currentSession.controller.settings.wtdata.minH !== "undefined" ? "<tr><td>" + OSApp.Language._( "Min Humidity" ) + "</td><td>" + OSApp.Weather.formatHumidity( OSApp.currentSession.controller.settings.wtdata.minH ) + "</td></tr>" : "" ) +
				( typeof OSApp.currentSession.controller.settings.wtdata.maxH !== "undefined" ? "<tr><td>" + OSApp.Language._( "Max Humidity" ) + "</td><td>" + OSApp.Weather.formatHumidity( OSApp.currentSession.controller.settings.wtdata.maxH ) + "</td></tr>" : "" ) +
				( typeof OSApp.currentSession.controller.settings.wtdata.wind !== "undefined" ? "<tr><td>" + OSApp.Language._( "Mean Wind" ) + "</td><td>" + OSApp.Weather.formatSpeed( OSApp.currentSession.controller.settings.wtdata.wind ) + "</td></tr>" : "" );
		}

		popup += ( typeof OSApp.currentSession.controller.settings.lwc === "number" ? "<tr><td>" + OSApp.Language._( "Last Request" ) + "</td><td>" + OSApp.Dates.dateToString( new Date( OSApp.currentSession.controller.settings.lwc * 1000 ), null, 2 ) + "</td></tr>" : "" );
		popup += ( typeof OSApp.currentSession.controller.settings.wterr === "number" ? "<tr><td>" + OSApp.Language._( "Last Response" ) + "</td><td>" + OSApp.Weather.getWeatherError( OSApp.currentSession.controller.settings.wterr ) + "</td></tr>" : "" );
		popup += ( typeof OSApp.currentSession.controller.settings.wtreason === "number" ? "<tr><td>" + OSApp.Language._( "Weather Reason" ) + "</td><td>" + OSApp.Weather.getWeatherReason( OSApp.currentSession.controller.settings.wtreason ) + "</td></tr>" : "" );
		popup += "</table></div>";

		if ( typeof OSApp.currentSession.controller.settings.otcs === "number" || (status && Object.hasOwn("status")) ) {
			popup += "<div class='debugWUHeading'>" + OSApp.Language._( "Integrations" ) + "</div>" +
				"<table class='debugWUTable'>";
			if (typeof OSApp.currentSession.controller.settings.otcs === "number")
				popup += "<tr><td>OpenThings Cloud</td><td>" + OSApp.SystemDiagnostics.resolveOTCStatus( OSApp.currentSession.controller.settings.otcs ) + "</td></tr>";
			if (status) {
				if (Object.hasOwn(status, "freeBytes"))
					popup += "<tr><td>" + OSApp.Language._( "Free Storage" ) + "</td><td>" + OSApp.SystemDiagnostics.format2(status.freeBytes/1024) + " KB</td></tr>";
				if (Object.hasOwn(status, "freeMemory"))
					popup += "<tr><td>" + OSApp.Language._( "Free Memory" ) + "</td><td>" + OSApp.SystemDiagnostics.format2(status.freeMemory/1024) + " KB</td></tr>";
				if (Object.hasOwn(status, "pingok"))
					popup += "<tr><td>" + OSApp.Language._( "Gateway pings OK since boot" ) + "</td><td>" + status.pingok + "</td></tr>";
				if (Object.hasOwn(status, "mqtt"))
					popup += "<tr><td>MQTT</td><td>" + (status.mqtt?"connected":"disconnected") + "</td></tr>";
				if (Object.hasOwn(status, "influxdb"))
					popup += "<tr><td>influxdb</td><td>" + (status.influxdb ? "enabled" : "disabled") + "</td></tr>";
				if (Object.hasOwn(status, "ifttt"))
					popup += "<tr><td>IFTTT</td><td>" + (status.ifttt?"enabled":"disabled") + "</td></tr>";
			}
			popup += "</table>";
		}

		if ( OSApp.currentSession.controller.settings.wtdata && ( typeof OSApp.currentSession.controller.settings.wtdata.wp === "string" || typeof OSApp.currentSession.controller.settings.wtdata.weatherProvider === "string" ) ) {
			popup += "<hr>";
			popup += OSApp.Weather.makeAttribution( OSApp.currentSession.controller.settings.wtdata.wp || OSApp.currentSession.controller.settings.wtdata.weatherProvider );
		}
		popup += "</div>";

		OSApp.UIDom.openPopup( $( popup ) );

		return false;
	});
	return false;
};

OSApp.SystemDiagnostics.format2 = function(value) {
	if (value === undefined || isNaN(value))
		return "";
	return ( +( Math.round( value + "e+2" )  + "e-2" ) );
};

OSApp.SystemDiagnostics.resolveOTCStatus = function( status ) {
	switch ( status ) {
		case 0:
			return OSApp.Language._( "Not Enabled" );
		case 1:
			return OSApp.Language._( "Connecting..." );
		case 2:
			return "<font class='debugWUError'>" + OSApp.Language._( "Disconnected" ) + "</font>";
		case 3:
			return "<font class='debugWUOK'>" + OSApp.Language._( "Connected" ) + "</font>";
	}
};
