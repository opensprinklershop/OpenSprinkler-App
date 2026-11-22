/* global $ */

var OSApp = OSApp || {};
OSApp.Analog = OSApp.Analog || {};

/**
 * Irrigation Database Integration for OpenSprinkler Analog.js
 *
 * This module integrates the Irrigation Database API into the Program Adjustments editor
 * allowing users to automatically set min/max sensor values based on plant type and climate zone.
 */

OSApp.Analog.IrrigationDB = {
    apiUrl: 'https://opensprinklershop.de/irrigationdb/api.php',
    selectedZone: null,

    /**
     * Initialize - load saved zone from localStorage
     */
    init: function() {
        this.selectedZone = localStorage.getItem('irrigationdb_zone') || 'D';
    },

    /**
     * Save selected zone to localStorage
     */
    saveZone: function(zone) {
        this.selectedZone = zone;
        localStorage.setItem('irrigationdb_zone', zone);
    },

    /**
     * Load the climate zones (A-F). Falls back to a static list when the
     * database is not reachable so the dialog still opens.
     */
    getZones: function(callback) {
        var fallback = [
            { zone_code: "A", zone_name: "Humid Temperate" },
            { zone_code: "B", zone_name: "Mediterranean" },
            { zone_code: "C", zone_name: "Continental" },
            { zone_code: "D", zone_name: "Central European" },
            { zone_code: "E", zone_name: "Arid / Semi-arid" },
            { zone_code: "F", zone_name: "Tropical" }
        ];
        if (this._zones && this._zones.length) {
            callback(this._zones);
            return;
        }
        var self = this;
        $.ajax({
            url: this.apiUrl,
            data: { endpoint: 'zones' },
            dataType: 'json',
            timeout: 8000,
            success: function(data) {
                var zones = Array.isArray(data) ? data.filter(function(z) { return z && z.zone_code; }) : [];
                zones = zones.map(function(z) {
                    return { zone_code: z.zone_code, zone_name: z.zone_name_localized || z.zone_name || z.zone_code };
                });
                if (!zones.length) zones = fallback;
                self._zones = zones;
                callback(zones);
            },
            error: function(xhr) {
                console.error('Error loading climate zones:', xhr);
                callback(fallback);
            }
        });
    },

    /**
     * Search for plants (autocomplete)
     */
    searchPlants: function(query, callback) {
        if (!query || query.length < 2) {
            callback([]);
            return;
        }

        $.ajax({
            url: this.apiUrl,
            data: {
                endpoint: 'search_plants',
                q: query
            },
            dataType: 'json',
            success: function(data) {
                callback(data);
            },
            error: function() {
                callback([]);
            }
        });
    },

    /**
     * Get irrigation recommendations for zone and plant
     */
    getRecommendations: function(zone, plant, callback) {
        $.ajax({
            url: this.apiUrl,
            data: {
                endpoint: 'recommendations',
                zone: zone,
                plant: plant
            },
            dataType: 'json',
            success: function(data) {
                callback(data);
            },
            error: function(xhr) {
                console.error('Error loading recommendations:', xhr);
                callback(null);
            }
        });
    },

    /**
     * Get irrigation settings (min/max) for specific plant and zone
     */
    getIrrigationSettings: function(zone, plant, callback) {
        $.ajax({
            url: this.apiUrl,
            data: {
                endpoint: 'get_settings',
                zone: zone,
                plant: plant
            },
            dataType: 'json',
            success: function(data) {
                callback(data);
            },
            error: function(xhr) {
                console.error('Error loading settings:', xhr);
                callback(null);
            }
        });
    },

    /**
     * Show the Irrigation Database dialog
     * This integrates into the Program Adjustments editor
     */
    showDialog: function(onSelect) {
        var self = this;

        // Get zones first
        this.getZones(function(zones) {
            $("#irrigationDBDialogOverlay").remove();

            var closeDialog = function(dialog) {
                $(document).off("click.irrigdb");
                dialog.remove();
            };

            var html =
                "<div id='irrigationDBDialogOverlay' style='position:fixed;inset:0;background:rgba(0,0,0,0.45);z-index:20000;overflow:auto;padding:24px 12px;'>" +
                "<div id='irrigationDBDialog' class='ui-content' style='max-width:600px;width:95%;margin:0 auto;background:#fff;border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,0.25);'>" +
                "<div data-role='header' data-theme='b'>" +
                "<a href='#' class='irrigdb-close ui-btn-right' data-role='button' data-theme='a' data-icon='delete' data-iconpos='notext'>" + OSApp.Language._("Close") + "</a>" +
                "<h1>" + OSApp.Language._("Irrigation Database") + "</h1>" +
                "</div>" +
                "<div class='ui-content'>" +

                // Climate Zone Selector
                "<label for='irrigdb-zone' class='select'>" + OSApp.Language._("Climate Zone") + ":</label>" +
                "<select data-mini='true' id='irrigdb-zone'>";

            zones.forEach(function(zone) {
                html += "<option value='" + zone.zone_code + "' " +
                    (zone.zone_code === self.selectedZone ? "selected" : "") + ">" +
                    zone.zone_code + " - " + OSApp.Language._(zone.zone_name) + "</option>";
            });

            html += "</select>" +

                // Plant Search Input
                "<label for='irrigdb-plant'>" + OSApp.Language._("Plant Name") + ":</label>" +
                "<input type='text' id='irrigdb-plant' placeholder='e.g. Buffalo Grass, Tomato, Rosemary' data-mini='true'>" +
                "<div id='irrigdb-suggestions' style='display:none; background:#fff; border:1px solid #ccc; max-height:150px; overflow-y:auto;'></div>" +

                // Search Button
                "<button id='irrigdb-search' data-theme='b' data-mini='true' style='margin-top:10px;'>" + OSApp.Language._("Search") + "</button>" +

                // Results Container
                "<div id='irrigdb-results' style='margin-top:20px; display:none;'></div>" +

                "</div>";
                "</div>" +
                "</div>";

            var popup = $(html);

            popup.find(".irrigdb-close").on("click", function(e) {
                e.preventDefault();
                closeDialog(popup);
                return false;
            });

            // Zone change handler
            popup.find("#irrigdb-zone").on("change", function() {
                self.saveZone($(this).val());
            });

            // Plant input autocomplete
            var suggestionsTimer = null;
            popup.find("#irrigdb-plant").on("input", function() {
                var query = $(this).val();
                clearTimeout(suggestionsTimer);

                if (query.length < 2) {
                    popup.find("#irrigdb-suggestions").hide().empty();
                    return;
                }

                suggestionsTimer = setTimeout(function() {
                    self.searchPlants(query, function(plants) {
                        var suggestions = popup.find("#irrigdb-suggestions");
                        suggestions.empty();

                        if (plants.length === 0) {
                            suggestions.hide();
                            return;
                        }

                        plants.forEach(function(plant) {
                            var item = $("<div style='padding:8px; cursor:pointer; border-bottom:1px solid #eee;'>" +
                                "<strong>" + plant.common_name + "</strong><br>" +
                                "<small>" + plant.category_name +
                                (plant.scientific_name ? " - <em>" + plant.scientific_name + "</em>" : "") +
                                "</small></div>");

                            item.on("click", function() {
                                popup.find("#irrigdb-plant").val(plant.common_name);
                                suggestions.hide();
                            });

                            suggestions.append(item);
                        });

                        suggestions.show();
                    });
                }, 300);
            });

            // Search button handler
            popup.find("#irrigdb-search").on("click", function() {
                var zone = popup.find("#irrigdb-zone").val();
                var plant = popup.find("#irrigdb-plant").val().trim();

                if (!plant) {
                    alert(OSApp.Language._("Please enter a plant name"));
                    return;
                }

                popup.find("#irrigdb-suggestions").hide();

                self.getIrrigationSettings(zone, plant, function(data) {
                    var resultsDiv = popup.find("#irrigdb-results");
                    resultsDiv.empty();

                    if (!data) {
                        resultsDiv.html("<p style='color:#999;'>" + OSApp.Language._("No results found. Make sure database has data for this plant and zone.") + "</p>").show();
                        return;
                    }

                    // If single result object, convert to array
                    var results = Array.isArray(data) ? data : [data];

                    if (results.length === 0) {
                        resultsDiv.html("<p style='color:#999;'>" + OSApp.Language._("No results found for this plant and zone combination.") + "</p>").show();
                        return;
                    }

                    var html = "<h3>" + OSApp.Language._("Results") + " (" + results.length + ")</h3>" +
                        "<table style='width:100%; border-collapse:collapse;'>" +
                        "<thead><tr style='background:#667eea; color:white;'>" +
                        "<th style='padding:8px; text-align:left;'>" + OSApp.Language._("Plant") + "</th>" +
                        "<th style='padding:8px; text-align:center;'>Min %</th>" +
                        "<th style='padding:8px; text-align:center;'>Max %</th>" +
                        "<th style='padding:8px; text-align:center;'>" + OSApp.Language._("Action") + "</th>" +
                        "</tr></thead><tbody>";

                    results.forEach(function(item) {
                        // Handle both min_value/max_value and start_irrigation/stop_irrigation
                        var minValue = item.min_value !== undefined ? item.min_value : item.start_irrigation;
                        var maxValue = item.max_value !== undefined ? item.max_value : item.stop_irrigation;
                        var category = item.category_name || item.plant_category || 'Unknown';

                        html += "<tr style='border-bottom:1px solid #eee;'>" +
                            "<td style='padding:8px;'><strong>" + item.plant_name + "</strong><br>" +
                            "<small>" + category + "</small></td>" +
                            "<td style='padding:8px; text-align:center;'><strong>" + minValue + "</strong></td>" +
                            "<td style='padding:8px; text-align:center;'><strong>" + maxValue + "</strong></td>" +
                            "<td style='padding:8px; text-align:center;'>" +
                            "<button class='irrigdb-select' data-min='" + minValue + "' " +
                            "data-max='" + maxValue + "' data-plant='" + item.plant_name + "' " +
                            "data-theme='b' data-mini='true'>" + OSApp.Language._("Select") + "</button>" +
                            "</td></tr>";

                        if (item.notes) {
                            html += "<tr style='background:#f9f9f9;'><td colspan='4' style='padding:4px 8px;'>" +
                                "<small><strong>" + OSApp.Language._("Note") + ":</strong> " + item.notes + "</small></td></tr>";
                        }
                    });

                    html += "</tbody></table>";

                    resultsDiv.html(html).show();

                    // Select button handlers
                    resultsDiv.find(".irrigdb-select").on("click", function() {
                        var btn = $(this);
                        var minValue = parseFloat(btn.data("min"));
                        var maxValue = parseFloat(btn.data("max"));
                        var plantName = btn.data("plant");

                        closeDialog(popup);

                        if (onSelect) {
                            onSelect({
                                min: minValue,
                                max: maxValue,
                                plant: plantName,
                                zone: zone
                            });
                        }
                    });

                    resultsDiv.enhanceWithin();
                });
            });

            // Allow search on Enter key
            popup.find("#irrigdb-plant").on("keypress", function(e) {
                if (e.which === 13) {
                    e.preventDefault();
                    popup.find("#irrigdb-search").click();
                }
            });

            // Close suggestions when clicking outside
            $(document).on("click.irrigdb", function(e) {
                if (!$(e.target).closest("#irrigdb-plant, #irrigdb-suggestions").length) {
                    popup.find("#irrigdb-suggestions").hide();
                }
            });

            popup.appendTo(document.body).enhanceWithin();
        });
    }
};

// Initialize on load
$(document).ready(function() {
    if (typeof OSApp.Analog !== 'undefined' && typeof OSApp.Analog.IrrigationDB !== 'undefined') {
        OSApp.Analog.IrrigationDB.init();
    }
});
