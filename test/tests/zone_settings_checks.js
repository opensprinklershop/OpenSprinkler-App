/* eslint-disable */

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

// OSApp.Dashboard.editStation opens the station dialog from crop steering: the
// station page is built off screen, the gear of the station is clicked, and the
// page is removed again once the dialog is gone. displayPage is stubbed here.
describe("Zone settings from crop steering", function () {
	var original, hadOption, option;

	beforeEach(function () {
		original = OSApp.Dashboard.displayPage;
		hadOption = Object.hasOwn(localStorage, "displayOption");
		option = localStorage.displayOption;
		$("#sprinklers, #stn_attrib").remove();
	});

	afterEach(function () {
		OSApp.Dashboard.displayPage = original;
		if (hadOption) {
			localStorage.displayOption = option;
		} else {
			delete localStorage.displayOption;
		}
		$("#sprinklers, #stn_attrib").remove();
	});

	it("editStation() should open the dialog of the station and clean up after it closed", function (done) {
		var clicked = null, seenOption = null;

		localStorage.displayOption = "2";
		OSApp.Dashboard.displayPage = function () {
			seenOption = localStorage.displayOption;
			var page = $("<div id=\"sprinklers\"><span class=\"station-settings\" id=\"attrib-3\" data-station=\"3\"></span></div>");
			page.on("click", ".station-settings", function () {
				clicked = $(this).data("station");
				$("body").append("<div id=\"stn_attrib\"></div>");
				setTimeout(function () { $("#stn_attrib").remove(); }, 300);
			});
			$("body").append(page);
		};

		OSApp.Dashboard.editStation(3, function (found) {
			try {
				assert.isTrue(found);
				assert.equal(clicked, 3);
				assert.equal(seenOption, "3", "station cards are built even when only programs are shown");
				assert.equal(localStorage.displayOption, "2", "the display option is restored");
				assert.lengthOf($("#sprinklers"), 0, "the off-screen station page is removed");
				done();
			} catch (e) {
				done(e);
			}
		});
	});

	it("editStation() should report false when the station card is missing", function (done) {
		this.timeout(8000);
		OSApp.Dashboard.displayPage = function () {
			$("body").append("<div id=\"sprinklers\"></div>");
		};

		OSApp.Dashboard.editStation(5, function (found) {
			try {
				assert.isFalse(found);
				assert.lengthOf($("#sprinklers"), 0);
				done();
			} catch (e) {
				done(e);
			}
		});
	});
});
