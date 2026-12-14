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

describe("Crop Steering Main Page Calculations", function () {
	var main = OSApp.CropSteeringMain;

	it("phaseBand() should split the day into dryback, P1, P2 and dryback", function () {
		var band = main.phaseBand(480, 660, 960);

		assert.deepEqual(band.map(function (s) { return s.phase; }), [0, 1, 2, 0]);
		assert.deepEqual(band.map(function (s) { return [s.from, s.to]; }), [[0, 480], [480, 660], [660, 960], [960, 1440]]);
		assert.closeTo(band[1].width, 12.5, 0.001);
		assert.closeTo(band.reduce(function (sum, s) { return sum + s.width; }, 0), 100, 0.001);
	});

	it("phaseBand() should drop empty segments and keep the order of the marks", function () {
		var band = main.phaseBand(0, 600, 300);

		assert.deepEqual(band.map(function (s) { return [s.phase, s.from, s.to]; }), [[1, 0, 600], [0, 600, 1440]]);
	});

	it("axis() should cover readings and thresholds and ignore missing readings", function () {
		var axis = main.axis([-1, 10.9, 11.2, -1, 45, 40]);

		assert.isAtMost(axis.min, 10.9);
		assert.isAtLeast(axis.max, 45);
		assert.isAtMost(axis.ticks.length, 7);
		assert.equal(axis.ticks[0], axis.min);
		assert.equal(axis.ticks[axis.ticks.length - 1], axis.max);
		assert.deepEqual(main.axis([-1, -1]).ticks, [0, 20, 40, 60, 80, 100]);
	});

	it("tracePath() should break the line at gaps", function () {
		var x = function (t) { return t; },
			y = function (v) { return v; };

		assert.equal(main.tracePath([1, 2, -1, 3, -1, -1, 4, 5], 5, x, y), "M0.0 1.0 L5.0 2.0 M15.0 3.0 L15.0 3.0 M30.0 4.0 L35.0 5.0");
		assert.equal(main.tracePath([-1, -1], 5, x, y), "");
		assert.equal(main.lastValidMinute({ int: 5, vwc: [1, 2, -1, 3, -1] }), 15);
		assert.equal(main.lastValidMinute({ int: 5, vwc: [-1] }), -1);
	});

	it("withStrategy() should move the default band along and keep a tuned one", function () {
		assert.deepEqual(main.withStrategy({ sid: 1, str: 1, dbl: 10, dbh: 20 }, 2), { sid: 1, str: 2, dbl: 25, dbh: 35 });
		assert.deepEqual(main.withStrategy({ sid: 1, str: 1, dbl: 12, dbh: 18 }, 2), { sid: 1, str: 2, dbl: 12, dbh: 18 });
		assert.deepEqual(main.withStrategy({ sid: 1, str: 0, dbl: 0, dbh: 0 }, 1), { sid: 1, str: 1, dbl: 10, dbh: 20 });
	});

	it("waterToday() should add up metered volumes and run times", function () {
		assert.deepEqual(main.waterToday([[600, 1, 40, 41, 30, 0.7], [615, 3, 41, -1, 30, -1]]), { count: 2, seconds: 60, volume: 0.7, metered: 1 });
		assert.deepEqual(main.waterToday(undefined), { count: 0, seconds: 0, volume: 0, metered: 0 });
	});

	it("replySupports() should tell the firmware with the main page functions", function () {
		assert.strictEqual(main.replySupports({ en: 1, zones: [{ sid: 0, str: 0, ndb: -1 }] }), true);
		assert.strictEqual(main.replySupports({ en: 1, zones: [{ sid: 0, ph: 1 }] }), false);
		assert.strictEqual(main.replySupports({ en: 1, zones: [] }), null);
		assert.strictEqual(main.replySupports("page not found"), false);
	});

	it("time helpers should read device time stamps as local time", function () {
		assert.equal(main.hhmm(485), "8:05");
		assert.equal(main.hhmm(1440), "24:00");
		assert.equal(main.epochMinute(20801 * 86400 + 18 * 3600 + 3 * 60 + 20), 1083);
		assert.equal(main.epochDay(20801 * 86400 + 5), 20801);
	});
});

describe("App URL path with a module named *-main.js", function () {
	it("getAppURLPath() should skip js/modules/crop-steering-main.js and use js/main.js", function () {
		var original = document.getElementsByTagName;
		document.getElementsByTagName = function () {
			return [
				{ src: "https://ui.example.org/dev/js/modules/crop-steering-main.js?v=1" },
				{ src: "https://ui.example.org/dev/js/main.js?v=2" }
			];
		};
		try {
			assert.equal(OSApp.UIDom.getAppURLPath(), "https://ui.example.org/dev/");
		} finally {
			document.getElementsByTagName = original;
		}
	});
});
