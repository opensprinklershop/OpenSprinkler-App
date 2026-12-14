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

describe("Sensor Assistant Logic", function () {
	var wizard = OSApp.SensorWizard,
		sensors = [
			{ nr: 2, type: 108, id: 0 },
			{ nr: 11, type: 2, id: 1 },
			{ nr: 12, type: 3, id: 1 },
			{ nr: 16, type: 5, id: 2 },
			{ nr: 20, type: 90, id: 3 },
			{ nr: 30, type: 1, id: 1 },
			{ nr: 31, type: 70, id: 0 }
		],
		state = function (extra) {
			return $.extend(true, {
				name: "Tisch 2", way: "new", action: "keep", target: 3, current: 1, alone: true, fromSupported: true,
				type70: true, sub: 2, edry: 3, por: 80,
				nr: { perm: 40, temp: 41, moist: 42 },
				names: { perm: "Tisch 2 Permittivity", temp: "Tisch 2 Temperature", moist: "Tisch 2 Substrate moisture" }
			}, extra);
		};

	it("freeAddress() should give the smallest address no RS485 sensor uses", function () {
		assert.equal(wizard.freeAddress(sensors), 3, "the id of an MQTT sensor is no bus address");
		assert.equal(wizard.freeAddress([]), 1);
		assert.equal(wizard.freeAddress([{ type: 9, id: 1 }, { type: 1, id: 2 }, { type: 4, id: 3 }]), 4);
		assert.equal(wizard.freeAddress([{ type: 3, id: 2 }]), 1);
	});

	it("freeAddress() should give up when all 247 addresses are taken", function () {
		var full = [], i;

		for (i = 1; i <= 247; i++) {
			full.push({ type: 1, id: i });
		}
		assert.isNull(wizard.freeAddress(full));
		full.splice(99, 1);
		assert.equal(wizard.freeAddress(full), 100);
	});

	it("addressUsers() should find the RS485 sensors of an address", function () {
		assert.deepEqual(wizard.addressUsers(sensors, 1).map(function (s) { return s.nr; }), [11, 12, 30]);
		assert.deepEqual(wizard.addressUsers(sensors, 3), []);
		assert.deepEqual(wizard.addressUsers(sensors, 0), []);
	});

	it("parseAddress() should accept 1 to 247 only", function () {
		assert.equal(wizard.parseAddress("17"), 17);
		assert.equal(wizard.parseAddress(247), 247);
		assert.equal(wizard.parseAddress(" 5 "), 5);
		assert.isNull(wizard.parseAddress("0"));
		assert.isNull(wizard.parseAddress("248"));
		assert.isNull(wizard.parseAddress("1.5"));
		assert.isNull(wizard.parseAddress("-3"));
		assert.isNull(wizard.parseAddress(""));
		assert.isNull(wizard.parseAddress(null));
		assert.isNull(wizard.parseAddress("12a"));
	});

	it("nextSensorNrs() should go on above the highest sensor number", function () {
		assert.deepEqual(wizard.nextSensorNrs(sensors, 3), [32, 33, 34]);
		assert.deepEqual(wizard.nextSensorNrs(sensors, 3, 40), [40, 41, 42]);
		assert.deepEqual(wizard.nextSensorNrs(sensors.concat([{ nr: 41 }]), 2, 40), [42, 43]);
		assert.deepEqual(wizard.nextSensorNrs([], 3), [1, 2, 3]);
		assert.deepEqual(wizard.nextSensorNrs(undefined, 1, 0), [1]);
	});

	it("checkAddressStep() should refuse a duplicate address", function () {
		assert.equal(wizard.checkAddressStep(state({ target: 1 }), sensors), "taken");
		assert.equal(wizard.checkAddressStep(state({ target: 2 }), sensors), "taken");
		assert.equal(wizard.checkAddressStep(state({ way: "known", action: "set", current: 9, target: 2 }), sensors), "taken");
		assert.equal(wizard.checkAddressStep(state({ target: 3 }), sensors), "");
	});

	it("checkAddressStep() should insist on a single sensor for the broadcast", function () {
		assert.equal(wizard.checkAddressStep(state({ alone: false }), sensors), "alone");
		assert.equal(wizard.checkAddressStep(state({ way: "known", action: "set", current: 9, target: 4, alone: false }), sensors), "",
			"the targeted way needs no such promise");
	});

	it("checkAddressStep() should check name and addresses", function () {
		assert.equal(wizard.checkAddressStep(state({ name: "  " }), sensors), "name");
		assert.equal(wizard.checkAddressStep(state({ target: null }), sensors), "target");
		assert.equal(wizard.checkAddressStep(state({ way: "known", current: null }), sensors), "current");
		assert.equal(wizard.checkAddressStep(state({ way: "known", action: "set", current: 5, target: 5 }), sensors), "same");
		assert.equal(wizard.checkAddressStep(state({ way: "known", action: "keep", current: 1 }), sensors), "",
			"keeping an address changes nothing on the bus, also when sensors of it exist");
	});

	it("checkAddressStep() should offer the targeted change only when the firmware has it", function () {
		var known = { way: "known", action: "set", current: 9, target: 4 };

		assert.equal(wizard.checkAddressStep(state($.extend({ fromSupported: false }, known)), sensors), "targeted");
		assert.equal(wizard.checkAddressStep(state($.extend({ fromSupported: null }, known)), sensors), "targeted");
		assert.equal(wizard.checkAddressStep(state($.extend({ fromSupported: true }, known)), sensors), "");
	});

	it("addressParams() should broadcast without and target with the current address", function () {
		assert.deepEqual(wizard.addressParams(state()), { nr: 40, id: 3 });
		assert.deepEqual(wizard.addressParams(state({ way: "known", action: "set", current: 7, target: 3 })), { nr: 40, id: 3, from: 7 });
		assert.isNull(wizard.addressParams(state({ way: "known", action: "keep", current: 7 })));
	});

	it("sensorParams() should create permittivity and temperature at the final address", function () {
		var perm = wizard.sensorParams("perm", state()),
			temp = wizard.sensorParams("temp", state({ way: "known", action: "keep", current: 7 }));

		assert.deepEqual(perm, { nr: 40, type: 3, group: 0, name: "Tisch 2 Permittivity", ip: 0, port: 0, id: 3, ri: 600, enable: 1, log: 1, show: 1 });
		assert.equal(temp.type, 2);
		assert.equal(temp.nr, 41);
		assert.equal(temp.id, 7);
	});

	it("sensorParams() should build the substrate moisture sensor from the two others", function () {
		var moist = wizard.sensorParams("moist", state());

		assert.equal(moist.type, 70);
		assert.equal(moist.nr, 42);
		assert.equal(moist.psn, 40);
		assert.equal(moist.tsn, 41);
		assert.equal(moist.sub, 2);
		assert.equal(moist.id, 0);
		assert.isUndefined(moist.edry);
		assert.isUndefined(moist.por);

		moist = wizard.sensorParams("moist", state({ sub: 255, edry: 2.5, por: 65 }));
		assert.equal(moist.sub, 255);
		assert.equal(moist.edry, 2.5);
		assert.equal(moist.por, 65);
	});

	it("sensorParams() should fall back to the SMT100 moisture sensor without type 70", function () {
		var moist = wizard.sensorParams("moist", state({ type70: false }));

		assert.equal(moist.type, 1);
		assert.equal(moist.id, 3);
		assert.isUndefined(moist.psn);
		assert.isUndefined(moist.sub);
	});

	it("checkSubstrate() should check the own values only", function () {
		assert.equal(wizard.checkSubstrate(state()), "");
		assert.equal(wizard.checkSubstrate(state({ sub: 255, edry: 0.5, por: 60 })), "edry");
		assert.equal(wizard.checkSubstrate(state({ sub: 255, edry: 31, por: 60 })), "edry");
		assert.equal(wizard.checkSubstrate(state({ sub: 255, edry: 3, por: 0 })), "por");
		assert.equal(wizard.checkSubstrate(state({ sub: 255, edry: 3, por: NaN })), "por");
		assert.equal(wizard.checkSubstrate(state({ sub: 255, edry: 3, por: 100 })), "");
		assert.equal(wizard.checkSubstrate(state({ type70: false, sub: 255, edry: 99, por: 0 })), "");
	});

	it("assignZone() should swap the sensor of a table and leave the rest alone", function () {
		var config = { en: 1, zones: [{ sid: 0, sn: 30, vt: 45 }, { sid: 2, sn: 12, vt: 50 }] },
			out = wizard.assignZone(config, { mode: "zone", sid: 2 }, 42, { sid: 0, sn: 0, vt: 45 }, null);

		assert.deepEqual(out, { en: 1, zones: [{ sid: 0, sn: 30, vt: 45 }, { sid: 2, sn: 42, vt: 50 }] });
		assert.equal(config.zones[1].sn, 12, "the input is not changed");
		assert.isNull(wizard.assignZone(config, { mode: "zone", sid: 5 }, 42, {}, null));
	});

	it("assignZone() should add a new table with the defaults and the band", function () {
		var config = { en: 0, zones: [{ sid: 0, sn: 30 }] },
			out = wizard.assignZone(config, { mode: "new", sid: 3 }, 42, { sid: 0, sn: 0, vt: 45, str: 0 }, [10, 20]);

		assert.deepEqual(out.zones[1], { sid: 3, sn: 42, vt: 45, str: 0, dbl: 10, dbh: 20 });
		assert.equal(out.en, 0);
		assert.equal(out.zones.length, 2);
		assert.isUndefined(wizard.assignZone(config, { mode: "new", sid: 3 }, 42, { vt: 45 }, null).zones[1].dbl);
		assert.isNull(wizard.assignZone(config, { mode: "new", sid: 0 }, 42, {}, null), "the station has a table already");
	});
});
