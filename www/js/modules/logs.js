/* global $, vis */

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
OSApp.Logs = OSApp.Logs || {};

OSApp.Logs.displayPage = function() {
	// Build the log page and add it to DOM
	var page = $(`
		<div data-role="page" id="logs">
			<div class="ui-content" role="main">
				<fieldset data-role="controlgroup" data-type="horizontal" data-mini="true" class="log_type">
					<input data-mini="true" type="radio" name="log_type" id="log_timeline" value="timeline">
					<label for="log_timeline">${OSApp.Language._("Timeline")}</label>
					<input data-mini="true" type="radio" name="log_type" id="log_table" value="table">
					<label for="log_table">${OSApp.Language._("Table")}</label>
					${ ( OSApp.currentSession.controller.options.sn1t === 2 || OSApp.currentSession.controller.options.sn2t === 2 ) ?
						`<input data-mini="true" type="radio" name="log_type" id="log_monthly" value="monthly">
					<label for="log_monthly">${OSApp.Language._("Monthly Water Report")}</label>` : "" }
				</fieldset>
				<fieldset data-role="collapsible" data-mini="true" id="log_options" class="center">
					<legend>${OSApp.Language._("Options")}</legend>
					<fieldset data-role="controlgroup" data-type="horizontal" id="table_sort">
						<p class="tight">${OSApp.Language._("Grouping:")}</p>
						<input data-mini="true" type="radio" name="table-group" id="table-sort-day" value="day" checked="checked">
						<label for="table-sort-day">${OSApp.Language._("Day")}</label>
						<input data-mini="true" type="radio" name="table-group" id="table-sort-station" value="station">
						<label for="table-sort-station">${OSApp.Language._("Station")}</label>
					</fieldset>
					<div class="ui-field-contain">
						<label for="log_start">${OSApp.Language._("Start:")}</label>
						<input data-mini="true" type="date" id="log_start">
						<label for="log_end">${OSApp.Language._("End:")}</label>
						<input data-mini="true" type="date" id="log_end">
					</div>
					<a data-role="button" data-icon="action" class="export_logs" href="#" data-mini="true">${OSApp.Language._("Export")}</a>
					<a data-role="button" class="red clear_logs" href="#" data-mini="true" data-icon="alert">
						${OSApp.Language._("Clear Logs")}
					</a>
				</fieldset>
				<div id="logs_list">
				</div>
			</div>
		</div>
	`);

	var logsList = page.find( "#logs_list" ),
		tableSort = page.find( "#table_sort" ),
		logOptions = page.find( "#log_options" ),
		data = [],
		groups = [],
		waterlog = [],
		flowlog = [],
		sortData = function( type, grouping ) {

			var sortedData = [],
				stats = {
					totalRuntime: 0,
					totalCount: 0
				};

			if ( type === "table" && grouping === "station" ) {
				for ( i = 0; i < stations.length; i++ ) {
					sortedData[ i ] = [];
				}
			}

			$.each( data, function() {
				var station = this[ 1 ],
					duration = parseInt( this[ 2 ] ),
					flowRate = ( typeof this[ 4 ] !== "undefined" ) ? OSApp.Utils.flowRateToVolume( parseFloat( this[ 4 ] ) ) : null,

					// Firmware 2.4.0(231)+ adds the metered volume of the run as a 6th field
					volume = ( typeof this[ 5 ] !== "undefined" && !isNaN( parseFloat( this[ 5 ] ) ) ) ? parseFloat( this[ 5 ] ) : null;

				// Adjust for negative watering time firmware bug
				if ( duration < 0 ) {
					duration += 65536;
				}

				var date = new Date( parseInt( this[ 3 ] * 1000 ) - ( duration * 1000 ) ),
					utc = new Date( date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(),  date.getUTCHours(),
						date.getUTCMinutes(), date.getUTCSeconds() );

				if ( typeof station === "string" ) {
					if ( station === "rd" ) {
						station = stations.length - 1;
					} else if ( station === "s1" ) {
						station = stations.length - 3;
					} else if ( station === "s2" ) {
						station = stations.length - 2;
					} else if ( station === "rs" ) {
						station = stations.length - 2;
					} else {
						return;
					}
				} else if ( typeof station === "number" ) {
					if ( station > stations.length - 2 || OSApp.Stations.isMaster( station ) ) {
						return;
					}

					stats.totalRuntime += duration;
					stats.totalCount++;
				}



				if ( type === "table" ) {
					switch ( grouping ) {
						case "station":
							var stationItem = [ utc, OSApp.Dates.dhms2str( OSApp.Dates.sec2dhms( duration ) ), station, new Date( utc.getTime() + ( duration * 1000 ) ), flowRate, volume ];
							sortedData[ station ].push( stationItem );
							break;
						case "day":
							var day = Math.floor( date.getTime() / 1000 / 60 / 60 / 24 ),
								item = [ utc, OSApp.Dates.dhms2str( OSApp.Dates.sec2dhms( duration ) ), station, new Date( utc.getTime() + ( duration * 1000 ) ), flowRate, volume ];

							// Item structure: [startDate, runtime, station, endDate, flowRate, volume]

							if ( typeof sortedData[ day ] !== "object" ) {
								sortedData[ day ] = [ item ];
							} else {
								sortedData[ day ].push( item );
							}

							break;
					}
				} else if ( type === "timeline" ) {
					var pid = parseInt( this[ 0 ] ),
						className, name, group;

					if ( this[ 1 ] === "rs" ) {
						className = "delayed";
						name = OSApp.Language._( "Rain Sensor" );
						group = name;
					} else if ( this[ 1 ] === "rd" ) {
						className = "delayed";
						name = OSApp.Language._( "Rain Delay" );
						group = name;
					} else if ( this[ 1 ] === "s1" ) {
						className = "delayed";
						name = OSApp.currentSession.controller.options.sn1t === 3 ? OSApp.Language._( "Soil Sensor" ) :
							( OSApp.currentSession.controller.options.sn1t === 1 ? OSApp.Language._( "Rain Sensor" ) : OSApp.Language._( "Sensor 1" ) );
						group = name;
					} else if ( this[ 1 ] === "s2" ) {
						className = "delayed";
						name = OSApp.currentSession.controller.options.sn2t === 3 ? OSApp.Language._( "Soil Sensor" ) :
							( OSApp.currentSession.controller.options.sn2t === 1 ? OSApp.Language._( "Rain Sensor" ) : OSApp.Language._( "Sensor 2" ) );
						group = name;
					} else if ( pid === 0 ) {
						return;
					} else {
						className = "program-" + ( ( pid + 3 ) % 4 );
						name = OSApp.Programs.pidToName( pid );
						group = OSApp.Stations.getName(station);
					}

					sortedData.push( {
						"start": utc,
						"end": new Date( utc.getTime() + ( duration * 1000 ) ),
						"className": className,
						"content": name,
						"pid": pid - 1,
						"group": group,
					} );
					if ( !groups.some( elem => elem.id === group ) ) {
						groups.push( {
							"id": group,
							"content": group
						} );
					}
				}
			} );

			if ( type === "timeline" ) {
				sortedData.sort( OSApp.Utils.sortByStation );
			}

			return [ sortedData, stats ];
		},
		sortExtraData = function( stats, type ) {
			var wlSorted = [],
				flSorted = [];

			var flowLogVolume = function( item ) {
				var unitid = parseInt( item[ 4 ], 10 );
				if ( unitid === 14 || unitid === 15 || unitid === 16 || unitid === 17 ) {
					return { value: parseFloat( item[ 0 ] ) || 0, unit: ( unitid === 15 || unitid === 17 ) ? "gal" : "L" };
				}
				return { value: OSApp.Utils.flowCountToVolume( item[ 0 ] ), unit: "L" };
			};
			var addVolume = function( totals, volume ) {
				totals[ volume.unit ] = ( totals[ volume.unit ] || 0 ) + volume.value;
				return totals;
			};
			var formatVolumeNumber = function( value, precision ) {
				return OSApp.Utils.formatNumber( parseFloat( value.toFixed( precision ) ), { maximumFractionDigits: precision } );
			};
			var formatVolume = function( volume ) {
				var precision = ( volume.unit === "L" ) ? OSApp.Utils.getFlowPrecision() : 2;
				return formatVolumeNumber( volume.value, precision ) + " " + volume.unit;
			};
			var formatTotals = function( totals ) {
				var parts = [];
				Object.keys( totals || {} ).forEach( function( unit ) {
					if ( totals[ unit ] > 0 ) {
						var precision = ( unit === "L" ) ? OSApp.Utils.getFlowPrecision() : 2;
						parts.push( formatVolumeNumber( totals[ unit ], precision ) + " " + unit );
					}
				} );
				return parts.join( " / " );
			};

			if ( waterlog.length ) {
				stats.avgWaterLevel = 0;
				$.each( waterlog, function() {
					wlSorted[ Math.floor( this[ 3 ] / 60 / 60 / 24 ) ] = this[ 2 ];
					stats.avgWaterLevel += this[ 2 ];
				} );
				stats.avgWaterLevel = parseFloat( ( stats.avgWaterLevel / waterlog.length ).toFixed( 2 ) );
			}

			if ( flowlog.length ) {
				stats.totalVolume = {};
				$.each( flowlog, function() {
					var volume = flowLogVolume( this );

					if ( type === "timeline" ) {
						var date = new Date( parseInt( this[ 3 ] * 1000 ) ),
							utc = new Date( date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(),  date.getUTCHours(),
								date.getUTCMinutes(), date.getUTCSeconds() );

						flSorted.push( {
							"start": new Date( utc.getTime() - parseInt( this[ 2 ] * 1000 ) ),
							"end": utc,
							"className": "flow",
							"content": formatVolume( volume ),
							"group": OSApp.Language._( "Flow Sensor" )
						} );
						if ( !groups.some( elem => elem.id === OSApp.Language._( "Flow Sensor" ) ) ) {
							groups.push( {
								"id": OSApp.Language._( "Flow Sensor" ),
								"content": OSApp.Language._( "Flow Sensor" )
							} );
						}
					} else {
						var day = Math.floor( this[ 3 ] / 60 / 60 / 24 );

						flSorted[ day ] = addVolume( flSorted[ day ] || {}, volume );
					}
					stats.totalVolume = addVolume( stats.totalVolume, volume );
				} );
				stats.totalVolumeText = formatTotals( stats.totalVolume );
			}

			return [ wlSorted, flSorted, stats ];
		},
		success = function( items, wl, fl ) {
			if ( typeof items !== "object" || items.length < 1 || ( items.result && items.result === 32 ) ) {
				$.mobile.loading( "hide" );
				resetLogsPage();
				return;
			}

			try {
				flowlog = JSON.parse( flowlog.replace( /,\s*inf/g, "" ) );
				//eslint-disable-next-line no-unused-vars
			} catch ( err ) {
				flowlog = [];
			}

			data = items;
			waterlog = $.isEmptyObject( wl ) ? [] : wl;
			flowlog = $.isEmptyObject( fl ) ? [] : fl;

			updateView();

			OSApp.Utils.exportObj( ".export_logs", data );

			$.mobile.loading( "hide" );
		},
		updateView = function() {
			if ( page.find( "#log_monthly" ).prop( "checked" ) ) {
				prepMonthly();
			} else if ( data.length < 1 ) {
				requestData();
			} else if ( page.find( "#log_table" ).prop( "checked" ) ) {
				prepTable();
			} else if ( page.find( "#log_timeline" ).prop( "checked" ) ) {
				prepTimeline();
			}
		},
		prepMonthly = function() {
			tableSort.hide();
			logOptions.collapsible( "collapse" );
			logsList.show();

			$.mobile.loading( "show" );

			OSApp.Firmware.sendToOS( "/jw?pw=", "json" ).then( function( result ) {
				$.mobile.loading( "hide" );

				if ( !result || typeof result !== "object" ) {
					logsList.html( OSApp.Language._( "Error retrieving log data. Please refresh to try again." ) );
					return;
				}

				var pulseRate = result.pr || 0,
					pulseDiv = result.pd || 1,
					records = ( result.records || [] ).filter( function( r ) { return Math.floor( r.ym / 12 ) >= 2000; } ),
					curr = result.curr || {},
					html = "";

				if ( pulseDiv < 1 ) {
					pulseDiv = 1;
				}

				var ymToLabel = function( ym ) {
					var y = Math.floor( ym / 12 ),
						m = ( ym % 12 ) + 1;
					return y + "/" + OSApp.Utils.pad( m );
				};

				var getLocalFlowPrecision = function() {
					var rate = pulseRate / ( 100 * pulseDiv );
					if ( rate < 0.001 ) return 5;
					if ( rate < 0.01 ) return 4;
					if ( rate < 0.1 ) return 3;
					return 2;
				};

				var flowToVolume = function( count ) {
					return parseFloat( ( count * pulseRate / ( 100 * pulseDiv ) ).toFixed( getLocalFlowPrecision() ) );
				};
				var flowToVolumeText = function( count ) {
					return OSApp.Utils.formatNumber( flowToVolume( count ), { maximumFractionDigits: getLocalFlowPrecision() } );
				};

				// Current month (skip if timestamp is invalid, e.g. Jan 1970 = epoch 0)
				if ( curr.ym && Math.floor( curr.ym / 12 ) >= 2000 ) {
					html += "<div class='ui-body-a center'><h3>" + OSApp.Language._( "Current Month" ) +
						" (" + ymToLabel( curr.ym ) + ")</h3>" +
						"<div><span class='bold'>" + OSApp.Language._( "Flow Count" ) + "</span>: " + curr.flow + "</div>";

					if ( pulseRate > 0 ) {
						html += "<div><span class='bold'>" + OSApp.Language._( "Volume" ) + "</span>: " +
							flowToVolumeText( curr.flow ) + " L</div>";
					}

					html += "</div>";
				}

				// History table
				if ( records.length > 0 ) {
					html += "<table data-role='table' class='ui-responsive table-stroke'>" +
						"<thead><tr>" +
						"<th>" + OSApp.Language._( "Month" ) + "</th>" +
						"<th>" + OSApp.Language._( "Flow Count" ) + "</th>";

					if ( pulseRate > 0 ) {
						html += "<th>" + OSApp.Language._( "Volume" ) + " (L)</th>";
					}

					html += "</tr></thead><tbody>";

					// Show most recent first
					for ( var i = records.length - 1; i >= 0; i-- ) {
						var rec = records[ i ];
						html += "<tr><td>" + ymToLabel( rec.ym ) + "</td>" +
							"<td>" + rec.flow + "</td>";

						if ( pulseRate > 0 ) {
							html += "<td>" + flowToVolumeText( rec.flow ) + "</td>";
						}

						html += "</tr>";
					}

					html += "</tbody></table>";
				} else if ( !curr.ym ) {
					html = OSApp.Language._( "No entries found in the selected date range" );
				}

				logsList.html( html ).enhanceWithin();
			}, function() {
				$.mobile.loading( "hide" );
				logsList.html( OSApp.Language._( "Error retrieving log data. Please refresh to try again." ) );
			} );
		},
		prepTimeline = function() {
			if ( data.length < 1 ) {
				resetLogsPage();
				return;
			}

			tableSort.hide();
			logsList.show();

			logOptions.collapsible( "collapse" );

			// Sync time format with 24 hour option
			var format = {};
			if ( !OSApp.uiState.is24Hour ) {
				format = {
					"minorLabels": {
						"hour": "h:mm A",
						"minute": "h:mm A",
						"day": "ddd D"
					}
				};
			} else {
				format = {
					"minorLabels": {
						"hour": "HH:mm",
						"minute": "HH:mm",
						"day": "ddd D"
					}
				};
			}

			var sortedData = sortData( "timeline" ),
				extraData = sortExtraData( sortedData[ 1 ], "timeline" ),
				fullData = sortedData[ 0 ].concat( extraData[ 1 ] ),
				stats = extraData[ 2 ],
				options = {
					"width":  "100%",
					"editable": false,
					"margin": {"item": 10, "axis": 0},
					"min": dates().start,
					"max": new Date( dates().end.getTime() + 86340000 ),
					"selectable": false,
					"showMajorLabels": false,
					"groupEditable": false,
					"zoomMin": 1000 * 60 * 60,
					"format": format,
					"zoomFriction": 1,
					"preferZoom": true
				},
				resize = function() {
					timeline.redraw();
				},
				reset = function() {
					$.mobile.window.off( "resize", resize );
				};

			logsList.on( "swiperight swipeleft", function( e ) {
				e.stopImmediatePropagation();
			} );

			page.find( "#logs_list" ).empty();

			var timeline;
			var renderTimeline = function() {
				timeline = new vis.Timeline( logsList.get( 0 ), fullData, options );
				timeline.setGroups( groups );

				// The items are plotted in device time (see the UTC-field mapping
				// above), the red "now" marker of vis-timeline defaults to the
				// browser clock. Move it to the device clock like the program
				// preview does, otherwise the two pages disagree whenever browser
				// and controller are in different time zones (ticket 3ZU-UZY-1H86).
				if ( OSApp.currentSession.controller.settings && OSApp.currentSession.controller.settings.devt ) {
					var dev = new Date( OSApp.currentSession.controller.settings.devt * 1000 );
					timeline.setCurrentTime( new Date( dev.getUTCFullYear(), dev.getUTCMonth(), dev.getUTCDate(),
						dev.getUTCHours(), dev.getUTCMinutes(), dev.getUTCSeconds() ) );
				}

				$.mobile.window.on( "resize", resize );
				page.one( "pagehide", reset );
				page.find( "input:radio[name='log_type']" ).one( "change", reset );

				logsList.prepend( showStats( stats ) );
			};

			// Load the timeline library on demand; it is kept off the critical path.
			if ( typeof vis !== "undefined" && vis.Timeline ) {
				renderTimeline();
			} else if ( window.OSApp && OSApp.Lazy && OSApp.Lazy.ensureTimeline ) {
				OSApp.Lazy.ensureTimeline( renderTimeline ).catch( function() {
					logsList.html( "<p class='center'>" + OSApp.Language._( "Timeline library not available. Please reload the page." ) + "</p>" );
				} );
			} else {
				logsList.html( "<p class='center'>" + OSApp.Language._( "Timeline library not available. Please reload the page." ) + "</p>" );
			}
		},
		prepTable = function() {
			if ( data.length < 1 ) {
				resetLogsPage();
				return;
			}

			tableSort.show();
			logsList.show();

			var grouping = page.find( "input:radio[name='table-group']:checked" ).val(),
				rawData = sortData( "table", grouping ),
				sortedData = rawData[ 0 ],
				extraData = sortExtraData( rawData [ 1 ] ),
				groupArray = [],
				wlSorted = extraData[ 0 ],
				flSorted = extraData[ 1 ],
				stats = extraData[ 2 ],
				tableHeader = "<table class=\"table-logs-datatables\"><thead><tr>" +
					"<th data-priority='1'>" + OSApp.Language._( "Station" ) + "</th>" +
					"<th data-priority='2'>" + OSApp.Language._( "Runtime" ) + "</th>" +
					"<th data-priority='3'>" + OSApp.Language._( "Start Time" ) + "</th>" +
					"<th data-priority='4'>" + OSApp.Language._( "End Time" ) + "</th>" +
					"<th data-priority='5'>" + OSApp.Language._( "Flow Rate" ) + "</th>" +
					"<th data-priority='6'>" + OSApp.Language._( "Water Used" ) + "</th>" +
					"</tr></thead><tbody>",
				html = showStats( stats ) + "<div data-role='collapsible-set' data-inset='true' data-theme='b' data-collapsed-icon='arrow-d' data-expanded-icon='arrow-u'>",
				i = 0,
				group, ct, k;

			// Return HH:MM:SS formatting for dt datetime object.
			var formatTime = function( dt, g ) {
				if ( g === "station" ) {
					return OSApp.Dates.dateToString( dt, false );
				} else {
					if ( OSApp.uiState.is24Hour ) {
						return OSApp.Utils.pad( dt.getHours() ) + ":" + OSApp.Utils.pad( dt.getMinutes() ) + ":" + OSApp.Utils.pad( dt.getSeconds() );
					} else {
						var period, hour;
						if ( dt.getHours() > 12 ) {
							hour = dt.getHours() - 12;
							period = "PM";
						} else if ( dt.getHours() === 12 ) {
							hour = 12;
							period = "PM";
						} else {
							hour = dt.getHours();
							period = "AM";
						}

						return hour + ":" + OSApp.Utils.pad( dt.getMinutes() ) + ":" + OSApp.Utils.pad( dt.getSeconds() ) + " " + period;

					}

				}
			};

			for ( group in sortedData ) {
				if ( Object.prototype.hasOwnProperty.call(sortedData,  group ) ) {
					ct = sortedData[ group ].length;
					if ( ct === 0 ) {
						continue;
					}
					groupArray[ i ] = "<div data-role='collapsible' data-collapsed='true'><h2>" +
						( ( grouping === "day" ) ? "<a class='ui-btn red ui-btn-corner-all delete-day day-" +
							group + "'>" + OSApp.Language._( "delete" ) + "</a>" : "" ) +
						"<div class='ui-btn-up-c ui-btn-corner-all custom-count-pos'>" +
						ct + " " + ( ( ct === 1 ) ? OSApp.Language._( "run" ) : OSApp.Language._( "runs" ) ) +
						"</div>" + ( grouping === "station" ? stations[ group ] : OSApp.Dates.dateToString(
							new Date( group * 1000 * 60 * 60 * 24 )
						).slice( 0, -9 ) ) +
						"</h2>";

					if ( wlSorted[ group ] ) {
						groupArray[ i ] += "<span style='border:none' class='" +
							( wlSorted[ group ] !== 100 ? ( wlSorted[ group ] < 100 ? "green " : "red " ) : "" ) +
							"ui-body ui-body-a center'>" + OSApp.Language._( "Average" ) + " " + OSApp.Language._( "Water Level" ) + ": " + wlSorted[ group ] + "%</span>";
					}

					if ( flSorted[ group ] ) {
						groupArray[ i ] += "<span style='border:none' class='ui-body ui-body-a'>" +
							OSApp.Language._( "Total Water Used" ) + ": " + Object.keys( flSorted[ group ] ).map( function( unit ) {
								var precision = ( unit === "L" ) ? OSApp.Utils.getFlowPrecision() : 2;
								return OSApp.Utils.formatNumber( parseFloat( flSorted[ group ][ unit ].toFixed( precision ) ), { maximumFractionDigits: precision } ) + " " + unit;
							} ).join( " / " ) +
							"</span>";
					}

					groupArray[ i ] += tableHeader;

					for ( k = 0; k < sortedData[ group ].length; k++ ) {
						var sid = ( grouping === 'station' ) ? group  : sortedData[group][k][2];
						var stationName = stations[sid];
						var runTime = sortedData[ group ][ k ][ 1 ];
						var startTime = formatTime( sortedData[ group ][ k ][ 0 ], grouping ) ;
						var endTime = formatTime( sortedData[ group ][ k ][ 3 ], grouping );
						var fRate = sortedData[ group ][ k ][ 4 ];
						var precision = OSApp.Utils.getFlowPrecision();
						var flowDisplay = ( typeof fRate === "number" ) ? fRate.toFixed( precision ) + " L/min" : "";

						// Volume of this run: the metered volume when the firmware logged it
						// (6th field), otherwise an estimate from the logged average flow
						// rate (L/min) times the run time, marked with "≈"
						var runMinutes = ( sortedData[ group ][ k ][ 3 ] - sortedData[ group ][ k ][ 0 ] ) / 60000;
						var meteredVolume = sortedData[ group ][ k ][ 5 ];
						var volumeDisplay = "";
						if ( typeof meteredVolume === "number" ) {
							volumeDisplay = OSApp.Utils.formatNumber( meteredVolume, { maximumFractionDigits: precision } ) + " L";
						} else if ( typeof fRate === "number" && runMinutes > 0 ) {
							volumeDisplay = "≈ " + OSApp.Utils.formatNumber( fRate * runMinutes, { maximumFractionDigits: 1 } ) + " L";
						}

						groupArray[ i ] += "<tr>" +
							"<td>" + stationName + "</td>" + // Station name
							"<td>" + runTime + "</td>" + // Runtime
							"<td>" + startTime + "</td>" + // Startdate
							"<td>" + endTime + "</td>" + // Enddate
							"<td>" + flowDisplay + "</td>" + // Flow rate
							"<td>" + volumeDisplay + "</td>" + // Volume
							"</tr>";
					}
					groupArray[ i ] += "</tbody></table></div>";

					i++;
				}
			}

			if ( grouping === "day" ) {
				groupArray.reverse();
			}

			logOptions.collapsible( "collapse" );
			logsList.html( html + groupArray.join( "" ) + "</div>" ).enhanceWithin();

			// Initialize datatables.net on all tables with class table-logs-datatables
			$( ".table-logs-datatables" ).DataTable( OSApp.UIDom.getDatatablesConfig() );

			logsList.find( ".delete-day" ).on( "click", function() {
				var day, date;

				$.each( this.className.split( " " ), function() {
					if ( this.indexOf( "day-" ) === 0 ) {
						day = this.split( "day-" )[ 1 ];
						return false;
					}
				} );

				date = OSApp.Dates.dateToString( new Date( day * 1000 * 60 * 60 * 24 ) ).slice( 0, -9 );

				OSApp.UIDom.areYouSure( OSApp.Language._( "Are you sure you want to " ) + OSApp.Language._( "delete" ) + " " + date + "?", "", function() {
					$.mobile.loading( "show" );
					OSApp.Firmware.sendToOS( "/dl?pw=&day=" + day ).done( function() {
						requestData();
						OSApp.Errors.showError( date + " " + OSApp.Language._( "deleted" ) );
					} );
				} );

				return false;
			} );

			OSApp.UIDom.fixInputClick( logsList );
		},
		showStats = function( stats ) {
			if ( stats.totalCount === 0 || stats.totalRuntime === 0 ) {
				return "";
			}

			var hasWater = typeof stats.avgWaterLevel !== "undefined";

			return "<div class='ui-body-a smaller center' id='logs_summary'>" +
				"<div><span class='bold'>" + OSApp.Language._( "Total Station Events" ) + "</span>: " + stats.totalCount + "</div>" +
				"<div><span class='bold'>" + OSApp.Language._( "Total Runtime" ) + "</span>: " + OSApp.Dates.dhms2str( OSApp.Dates.sec2dhms( stats.totalRuntime ) ) + "</div>" +
				( hasWater ?
						"<div><span class='bold'>" +  OSApp.Language._( "Average" ) + " " + OSApp.Language._( "Water Level" ) + "</span>: <span class='" +
						( stats.avgWaterLevel !== 100 ? ( stats.avgWaterLevel < 100 ? "green-text" : "red-text" ) : "" ) +
						"'>" + stats.avgWaterLevel + "%</span></div>" : ""
				) +
				( stats.totalVolumeText ? "<div><span class='bold'>" + OSApp.Language._( "Total Water Used" ) + "</span>: " + stats.totalVolumeText +
					( hasWater && stats.avgWaterLevel < 100 && stats.totalVolume && stats.totalVolume.L ? " (<span class='green-text'>" + ( stats.totalVolume.L - ( stats.totalVolume.L * ( stats.avgWaterLevel / 100 ) ) ).toFixed( OSApp.Utils.getFlowPrecision() ) + "L saved</span>)" : "" ) +
					"</div>" : "" ) +
				"</div>";
		},
		resetLogsPage = function() {
			data = [];
			logOptions.collapsible( "expand" );
			tableSort.hide();
			logsList.show().html( OSApp.Language._( "No entries found in the selected date range" ) );
		},
		fail = function() {
			$.mobile.loading( "hide" );

			tableSort.empty().hide();
			logsList.show().html( OSApp.Language._( "Error retrieving log data. Please refresh to try again." ) );
		},
		dates = function() {
			var sDate = logStart.val().split( "-" ),
				eDate = logEnd.val().split( "-" );
			return {
				start: new Date( sDate[ 0 ], sDate[ 1 ] - 1, sDate[ 2 ] ),
				end: new Date( eDate[ 0 ], eDate[ 1 ] - 1, eDate[ 2 ] )
			};
		},
		parms = function() {
			return "start=" + ( dates().start.getTime() / 1000 ) + "&end=" + ( ( dates().end.getTime() / 1000 ) + 86340 );
		},
		requestData = function() {
			var endtime = dates().end.getTime() / 1000,
				starttime = dates().start.getTime() / 1000;

			if ( endtime < starttime ) {
				resetLogsPage();
				OSApp.Errors.showError( OSApp.Language._( "Start time cannot be greater than end time" ) );
				return;
			}

			var delay = 0;
			$.mobile.loading( "show" );

			if ( ( endtime - starttime ) > 31540000 ) {
				OSApp.Errors.showError( OSApp.Language._( "The requested time span exceeds the maximum of 1 year and has been adjusted" ), 3500 );
				var nDate = dates().start;
				nDate.setFullYear( nDate.getFullYear() + 1 );
				$( "#log_end" ).val( nDate.getFullYear() + "-" + OSApp.Utils.pad( nDate.getMonth() + 1 ) + "-" + OSApp.Utils.pad( nDate.getDate() ) );
				delay = 500;
			}

			var wlDefer = OSApp.Firmware.sendToOS( "/jl?pw=&type=wl&" + parms(), "json" ),
				flDefer = OSApp.Firmware.sendToOS( "/jl?pw=&type=fl&" + parms() );

			setTimeout( function() {
				$.when(
					OSApp.Firmware.sendToOS( "/jl?pw=&" + parms(), "json" ),
					wlDefer,
					flDefer
				).then( success, fail );
			}, delay );
		},
		isNarrow = window.innerWidth < 640 ? true : false,
		logStart = page.find( "#log_start" ),
		logEnd = page.find( "#log_end" ),
		stations, logtimeout, i;

	// Bind clear logs button
	page.find( ".clear_logs" ).on( "click", function() {
		OSApp.Logs.clearLogs( requestData );
		return false;
	} );

	// Automatically update the log viewer when changing the date range
	if ( OSApp.currentDevice.isiOS ) {
		logStart.add( logEnd ).on( "blur", function() {
			if ( page.hasClass( "ui-page-active" ) ) {
				requestData();
			}
		} );
	} else {
		logStart.add( logEnd ).change( function() {
			clearTimeout( logtimeout );
			logtimeout = setTimeout( requestData, 1000 );
		} );
	}

	// Automatically update log viewer when switching table sort
	tableSort.find( "input[name='table-group']" ).change( function() {
		prepTable();
	} );

	//Bind view change buttons
	page.find( "input:radio[name='log_type']" ).change( updateView );

	page.on( {
		pagehide: function() {
			page.detach();
		},
		pageshow: function() {
			if ( page.find( "#log_monthly" ).prop( "checked" ) ) {
				prepMonthly();
			} else {
				requestData();
			}
		}
	} );

	page.find( "#log_timeline" ).prop( "checked", !isNarrow );
	page.find( "#log_table" ).prop( "checked", isNarrow );

	function begin() {
		var additionalMetrics = [
			OSApp.currentSession.controller.options.sn1t === 3 ? OSApp.Language._( "Soil Sensor" ) :
				( OSApp.currentSession.controller.options.sn1t === 1 ? OSApp.Language._( "Rain Sensor" ) : OSApp.Language._( "Sensor 1" ) ),
			OSApp.currentSession.controller.options.sn2t === 3 ? OSApp.Language._( "Soil Sensor" ) :
				( OSApp.currentSession.controller.options.sn2t === 1 ? OSApp.Language._( "Rain Sensor" ) : OSApp.Language._( "Sensor 2" ) ),
			OSApp.Language._( "Rain Delay" )
		];

		stations = $.merge( $.merge( [], OSApp.currentSession.controller.stations?.snames ), additionalMetrics );
		page.find( ".clear_logs" ).removeClass( "hidden" );

		if ( logStart.val() === "" || logEnd.val() === "" ) {
			var now = new Date( OSApp.currentSession.controller.settings.devt * 1000 );
			logStart.val( new Date( now.getTime() - 604800000 ).toISOString().slice( 0, 10 ) );
			logEnd.val( now.toISOString().slice( 0, 10 ) );
		}

		OSApp.UIDom.changeHeader( {
			title: OSApp.Language._( "Logs" ),
			leftBtn: {
				icon: "carat-l",
				text: OSApp.Language._( "Back" ),
				class: "ui-toolbar-back-btn",
				on: OSApp.UIDom.goBack
			},
			rightBtn: {
				icon: "refresh",
				text: OSApp.Language._( "Refresh" ),
				on: requestData
			}
		} );

		$( "#logs" ).remove();
		$.mobile.pageContainer.append( page );
	}

	return begin();
};

OSApp.Logs.clearLogs = function( callback ) {
	callback = callback || function() {};
	OSApp.UIDom.areYouSure( OSApp.Language._( "Are you sure you want to clear ALL your log data?" ), "", function() {
		var url = OSApp.Firmware.isOSPi() ? "/cl?pw=" : "/dl?pw=&day=all";
		$.mobile.loading( "show" );
		OSApp.Firmware.sendToOS( url ).done( function() {
			if ( typeof callback === "function" ) {
				callback();
			}
			OSApp.Errors.showError( OSApp.Language._( "Logs have been cleared" ) );
		} );
	} );
};
