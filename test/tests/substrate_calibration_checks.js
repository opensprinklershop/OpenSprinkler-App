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

describe("Substrate Moisture Calibration", function () {
	var analog = OSApp.Analog;

	it("parseCalPoints() should read permittivity, water content and optional temperature", function () {
		assert.deepEqual(analog.parseCalPoints("12.5:30:21.4;20:45"), [{ e: 12.5, v: 30, t: 21.4 }, { e: 20, v: 45, t: null }]);
		assert.deepEqual(analog.parseCalPoints(""), []);
		assert.deepEqual(analog.parseCalPoints(undefined), []);
		assert.deepEqual(analog.parseCalPoints("8:12:"), [{ e: 8, v: 12, t: null }]);
	});

	it("parseCalPoints() should drop broken points and stop at six", function () {
		assert.deepEqual(analog.parseCalPoints("abc;5;0.5:20;9:120;9:-1;10:25"), [{ e: 10, v: 25, t: null }]);
		assert.equal(analog.parseCalPoints("2:1;3:2;4:3;5:4;6:5;7:6;8:7;9:8").length, 6);
	});

	it("formatCalPoints() should write the text the controller expects", function () {
		assert.equal(analog.formatCalPoints([{ e: 12.5, v: 30, t: 21.4 }, { e: 20, v: 45, t: null }]), "12.5:30:21.4;20:45");
		assert.equal(analog.formatCalPoints([]), "", "an empty text removes the points");
		assert.equal(analog.formatCalPoints([{ e: 12.3456, v: 30.129, t: 21.449 }]), "12.35:30.13:21.45");
		assert.equal(analog.formatCalPoints(analog.parseCalPoints("12.5:30:21.4;20:45")), "12.5:30:21.4;20:45");
	});

	it("validAlpha() should accept 0.05 to 1 by amount", function () {
		assert.equal(analog.validAlpha("0.5"), 0.5);
		assert.equal(analog.validAlpha("0,33"), 0.33);
		assert.equal(analog.validAlpha(1), 1);
		assert.equal(analog.validAlpha(-0.5), -0.5);
		assert.isNull(analog.validAlpha("0.01"));
		assert.isNull(analog.validAlpha("1.2"));
		assert.isNull(analog.validAlpha("0"));
		assert.isNull(analog.validAlpha(""));
	});

	it("calPointFromReadings() should take the readings and the weighed water content", function () {
		var perm = { nr: 12, type: 3, data_ok: 1, data: 14.237 },
			temp = { nr: 11, type: 2, data_ok: 1, data: 21.44 };

		assert.deepEqual(analog.calPointFromReadings([], perm, temp, "32,5"), { point: { e: 14.24, v: 32.5, t: 21.4 } });
		assert.deepEqual(analog.calPointFromReadings([], perm, null, 40), { point: { e: 14.24, v: 40, t: null } });
		assert.deepEqual(analog.calPointFromReadings([], perm, { data_ok: 0, data: 3 }, 40).point.t, null);
	});

	it("calPointFromReadings() should use the permittivity the substrate sensor itself worked with", function () {
		var self = { nr: 31, type: 70, data_ok: 1, data: 38.2, nativedata: 1523 };

		assert.equal(analog.calPointFromReadings([], self, null, 30).point.e, 15.23);
	});

	it("calPointFromReadings() should refuse missing readings, bad values and a seventh point", function () {
		var perm = { nr: 12, type: 3, data_ok: 1, data: 14.2 },
			six = analog.parseCalPoints("2:1;3:2;4:3;5:4;6:5;7:6");

		assert.deepEqual(analog.calPointFromReadings([], { nr: 12, type: 3, data_ok: 0, data: 14.2 }, null, 30), { error: "perm" });
		assert.deepEqual(analog.calPointFromReadings([], undefined, null, 30), { error: "perm" });
		assert.deepEqual(analog.calPointFromReadings([], perm, null, ""), { error: "value" });
		assert.deepEqual(analog.calPointFromReadings([], perm, null, 130), { error: "value" });
		assert.deepEqual(analog.calPointFromReadings(six, perm, null, 30), { error: "full" });
	});
});

describe("Sensor Assistant Address Search", function () {
	var wizard = OSApp.SensorWizard,
		state = function (extra) {
			return $.extend(true, {
				way: "new", action: "keep", target: 3, current: 1, fromSupported: true, findSupported: true, found: null,
				nr: { perm: 40, temp: 41, moist: 42 }, created: []
			}, extra);
		};

	it("findParams() should read by broadcast or ask one address", function () {
		assert.deepEqual(wizard.findParams(40), { nr: 40, find: 1 });
		assert.deepEqual(wizard.findParams(40, null), { nr: 40, find: 1 });
		assert.deepEqual(wizard.findParams(40, 9), { nr: 40, find: 1, from: 9 });
	});

	it("addressPlan() should look first when the firmware can read an address", function () {
		assert.deepEqual(wizard.addressPlan(state()), ["find", "free", "addr"]);
		assert.deepEqual(wizard.addressPlan(state({ way: "known", action: "set" })), ["find", "free", "addr"]);
		assert.deepEqual(wizard.addressPlan(state({ way: "known", action: "keep" })), ["find"]);
		assert.deepEqual(wizard.addressPlan(state({ findSupported: false })), ["addr"]);
		assert.deepEqual(wizard.addressPlan(state({ findSupported: null, way: "known", action: "keep" })), []);
	});

	it("addressParams() should address a found sensor directly instead of by broadcast", function () {
		assert.deepEqual(wizard.addressParams(state({ found: 7 })), { nr: 40, id: 3, from: 7 });
		assert.isNull(wizard.addressParams(state({ found: 3 })), "the sensor has the address already: nothing to write");
		assert.deepEqual(wizard.addressParams(state({ found: null })), { nr: 40, id: 3 });
		assert.deepEqual(wizard.addressParams(state({ way: "known", action: "set", current: 5, found: 5 })), { nr: 40, id: 3, from: 5 });
	});

	it("foreignSensors() should leave out what this run has created", function () {
		var sensors = [{ nr: 30, type: 1, id: 1 }, { nr: 40, type: 3, id: 3 }, { nr: 41, type: 2, id: 3 }];

		assert.deepEqual(wizard.foreignSensors(sensors, state({ created: ["perm"] })).map(function (s) { return s.nr; }), [30, 41]);
		assert.deepEqual(wizard.foreignSensors(sensors, state()).length, 3);
		assert.equal(wizard.checkAddressStep($.extend(state({ created: ["perm"], alone: true }), { name: "T" }),
			wizard.foreignSensors([{ nr: 40, type: 3, id: 3 }], state({ created: ["perm"] }))), "", "the own sensor does not block its address");
	});

	it("sensorParams() should create the substrate sensor without temperature correction", function () {
		var moist = wizard.sensorParams("moist", $.extend(state(), { type70: true, sub: 2, names: { moist: "x" } }));

		assert.equal(moist.tc, 0);
		assert.isUndefined(moist.alpha);
		assert.isUndefined(moist.cal);
	});
});

describe("Substrate Moisture Calibration Fit", function () {
	it("calPointsMisfit() should flag a dry permittivity held at 1", function () {
		assert.isTrue(OSApp.Analog.calPointsMisfit({ fn: 1, fed: 1, fa: 0.5 }));
		assert.isFalse(OSApp.Analog.calPointsMisfit({ fn: 2, fed: 1.486061, fa: 0.31 }));
		assert.isFalse(OSApp.Analog.calPointsMisfit({ fn: 0, fed: 1 }), "no points: the preset is in use");
		assert.isFalse(OSApp.Analog.calPointsMisfit({}));
		assert.isFalse(OSApp.Analog.calPointsMisfit(undefined));
	});
});

describe("Substrate Moisture Calibration Scale", function () {
	it("calPointFromReadings() should bring a permittivity reported times 100 back to scale", function () {
		assert.equal(OSApp.Analog.calPointFromReadings([], { nr: 12, type: 3, data_ok: 1, data: 622 }, null, 20).point.e, 6.22);
		assert.equal(OSApp.Analog.calPointFromReadings([], { nr: 12, type: 3, data_ok: 1, data: 62.2 }, null, 20).point.e, 62.2);
	});
});
