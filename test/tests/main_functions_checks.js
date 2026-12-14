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

describe("Main Functions Selection", function () {
	var mf = OSApp.MainFunctions,
		all = { classic: true, cs: true, wb: true, sensors: true, irx: true },
		plain = { classic: true, cs: false, wb: false, sensors: false, irx: false };

	it("normalize() should keep known ids once, in order, and drop unsupported ones", function () {
		assert.deepEqual(mf.normalize(["cs", "bogus", "classic", "cs", 7]), ["cs", "classic"]);
		assert.deepEqual(mf.normalize(["cs", "wb", "classic"], { classic: true, wb: true }), ["wb", "classic"]);
		assert.deepEqual(mf.normalize("cs"), []);
		assert.deepEqual(mf.normalize(null), []);
	});

	it("suggest() should start from the state of the controller", function () {
		assert.deepEqual(mf.suggest({ supported: all, csOn: false, csZones: 0, wbOn: false }), ["classic"]);
		assert.deepEqual(mf.suggest({ supported: all, csOn: true, csZones: 3, wbOn: false }), ["classic", "cs"]);
		assert.deepEqual(mf.suggest({ supported: all, csOn: true, csZones: 1, wbOn: true }), ["classic", "cs", "wb"]);
		assert.deepEqual(mf.suggest({ supported: all, csOn: false, csZones: 2, wbOn: true }), ["classic", "wb"]);
	});

	it("suggest() should not offer crop steering without tables, nor what the controller lacks", function () {
		assert.deepEqual(mf.suggest({ supported: all, csOn: true, csZones: 0, wbOn: false }), ["classic"]);
		assert.deepEqual(mf.suggest({ supported: plain, csOn: true, csZones: 2, wbOn: true }), ["classic"]);
	});

	it("suggest() should put crop steering first when it was the start page before", function () {
		assert.deepEqual(mf.suggest({ supported: all, csOn: true, csZones: 2, wbOn: false, legacyCsStart: true }), ["cs", "classic"]);
		assert.deepEqual(mf.suggest({ supported: all, csOn: true, csZones: 0, wbOn: false, legacyCsStart: true }), ["cs", "classic"]);
		assert.deepEqual(mf.suggest({ supported: all, csOn: false, csZones: 2, wbOn: false, legacyCsStart: true }), ["classic"]);
	});

	it("effective() should prefer the saved selection and never be empty", function () {
		assert.deepEqual(mf.effective(["cs"], ["classic", "wb"], all), ["cs"]);
		assert.deepEqual(mf.effective(null, ["classic", "wb"], all), ["classic", "wb"]);
		assert.deepEqual(mf.effective(["cs", "wb"], ["classic"], plain), ["classic"]);
		assert.deepEqual(mf.effective(["cs", "classic"], ["classic"], plain), ["classic"]);
		assert.deepEqual(mf.effective([], [], all), ["classic"]);
	});

	it("startHashFor() should open the station list for the classic view alone", function () {
		assert.equal(mf.startHashFor(["classic"]), "#sprinklers");
		assert.equal(mf.startHashFor([]), "#sprinklers");
		assert.equal(mf.startHashFor(null), "#sprinklers");
	});

	it("startHashFor() should open the page of a single function and the overview for several", function () {
		assert.equal(mf.startHashFor(["cs"]), "#cropsteering-main");
		assert.equal(mf.startHashFor(["wb"]), "#waterbalance");
		assert.equal(mf.startHashFor(["sensors"]), "#analogsensorconfig");
		assert.equal(mf.startHashFor(["classic", "cs"]), "#overview");
		assert.equal(mf.startHashFor(["cs", "wb", "sensors"]), "#overview");
	});

	it("menuVisibility() should hide nothing as long as no selection is saved", function () {
		var menu = mf.menuVisibility(null, ["classic"], all);

		assert.isTrue(menu.cs);
		assert.isFalse(menu.csSetup, "set up from the crop steering page, not from the side menu");
		assert.isTrue(menu.wb);
		assert.isTrue(menu.setup);
		assert.isFalse(menu.overview);
		assert.isFalse(menu.stations);
	});

	it("menuVisibility() should hide the entries of functions that are not selected", function () {
		var menu = mf.menuVisibility(["classic", "wb"], ["classic", "wb"], all);

		assert.isFalse(menu.cs);
		assert.isFalse(menu.csSetup);
		assert.isTrue(menu.wb);
		assert.isTrue(menu.setup);
		assert.isTrue(menu.overview);
		assert.isTrue(menu.stations);

		menu = mf.menuVisibility(["cs"], ["cs"], all);
		assert.isTrue(menu.cs);
		assert.isFalse(menu.csSetup, "set up from the crop steering page, not from the side menu");
		assert.isFalse(menu.wb);
		assert.isFalse(menu.overview);
		assert.isFalse(menu.stations, "deselected classic view: no station list in the menu");
		assert.isFalse(menu.programs, "deselected classic view: no program entries");
		assert.isTrue(menu.sensors, "crop steering needs the sensor entries");

		menu = mf.menuVisibility(["cs", "classic"], ["cs", "classic"], all);
		assert.isTrue(menu.stations, "classic view selected but not the start page");
		assert.isTrue(menu.programs);

		menu = mf.menuVisibility(["wb"], ["wb"], all);
		assert.isFalse(menu.sensors, "neither sensors nor crop steering selected");
	});

	it("menuVisibility() should follow what the controller supports", function () {
		var menu = mf.menuVisibility(null, ["classic"], plain);

		assert.isFalse(menu.setup, "no extra function: no setup entry");
		assert.isFalse(menu.cs);
		assert.isFalse(menu.wb);

		// Older crop steering without the main page: its setup entry is nobody's to hide
		menu = mf.menuVisibility(["classic"], ["classic"], { classic: true, cs: false, wb: true, sensors: false, irx: true });
		assert.isTrue(menu.csSetup);
		assert.isFalse(menu.wb);
		assert.isTrue(menu.setup);

		assert.isTrue(mf.menuVisibility(null, ["classic"], { classic: true, sensors: true }).setup);
	});

	it("changes() should name what has to be switched on the controller", function () {
		var state = { cs: { en: 1 }, wb: { en: 0 } };

		assert.deepEqual(mf.changes(["classic", "cs"], ["classic"], state), { off: ["cs"], on: [] });
		assert.deepEqual(mf.changes(["classic"], ["classic", "wb"], state), { off: [], on: ["wb"] });
		assert.deepEqual(mf.changes(["classic", "cs"], ["cs", "wb"], state), { off: [], on: ["wb"] });
		assert.deepEqual(mf.changes(["classic", "wb"], ["classic"], state), { off: [], on: [] }, "already off: nothing to ask");
		assert.deepEqual(mf.changes(["classic"], ["classic", "cs"], state), { off: [], on: [] }, "already on: nothing to ask");
		assert.deepEqual(mf.changes(["classic", "cs"], ["classic"], { cs: null, wb: null }), { off: [], on: [] }, "state unknown");
	});

	it("changes() should offer to disable the programs with the classic view and to enable them again", function () {
		var off = { cs: { en: 1 }, wb: null, classic: { running: true, restorable: false } },
			back = { cs: { en: 1 }, wb: null, classic: { running: false, restorable: true } };

		assert.deepEqual(mf.changes(["classic", "cs"], ["cs"], off), { off: ["classic"], on: [] });
		assert.deepEqual(mf.changes(["classic", "cs"], ["cs"], back), { off: [], on: [] }, "no enabled program: nothing to ask");
		assert.deepEqual(mf.changes(["cs"], ["cs", "classic"], back), { off: [], on: ["classic"] });
		assert.deepEqual(mf.changes(["cs"], ["cs", "classic"], off), { off: [], on: [] }, "nothing to enable again");
	});

	it("restorable() should enable only programs that are still there with the same name and disabled", function () {
		var programs = [{ i: 0, n: "Morgen", en: 0 }, { i: 1, n: "Abend", en: 1 }, { i: 2, n: "Neu", en: 0 }];

		assert.deepEqual(mf.restorable([{ i: 0, n: "Morgen" }, { i: 1, n: "Abend" }, { i: 2, n: "Alt" }, { i: 5, n: "Weg" }], programs),
			[{ i: 0, n: "Morgen" }], "enabled by hand, renamed and deleted ones are left alone");
		assert.deepEqual(mf.programList([{ i: 1 }, null, { i: -1 }, { i: "2" }]), [{ i: 1, n: "" }]);
	});

	it("platformAllowed() should leave out the ESP8266 and keep ESP32 and OSPi", function () {
		var session = OSApp.currentSession,
			saved = session.controller,
			check = function (options) {
				session.controller = { options: options, settings: {} };
				return mf.platformAllowed();
			};

		try {
			assert.isFalse(check({ hwv: 30, fwv: 233, feature: "ASB" }), "ESP8266");
			assert.isTrue(check({ hwv: 30, fwv: 240, feature: "ASB,ESP32" }), "ESP32 reports ESP32 in its features");
			assert.isTrue(check({ hwv: 64, fwv: "2.4.0 OSPi", feature: "ASB" }), "OSPi");
			assert.isTrue(check({ fwv: 240 }), "unknown hardware: allowed");

			check({ hwv: 30, fwv: 233, feature: "ASB" });
			assert.deepEqual(mf.supported(), mf.NONE_SUPPORTED);
			assert.deepEqual(mf.selection(), ["classic"]);
			assert.isNull(mf.storedSelection());
		} finally {
			session.controller = saved;
		}
	});

	it("move() and setupOrder() should keep the order of the start page", function () {
		assert.deepEqual(mf.move(["classic", "cs", "wb"], "cs", -1), ["cs", "classic", "wb"]);
		assert.deepEqual(mf.move(["classic", "cs", "wb"], "cs", 1), ["classic", "wb", "cs"]);
		assert.deepEqual(mf.move(["classic", "cs", "wb"], "classic", -1), ["classic", "cs", "wb"]);
		assert.deepEqual(mf.move(["classic", "cs", "wb"], "wb", 1), ["classic", "cs", "wb"]);
		assert.deepEqual(mf.setupOrder(["wb", "classic"]), ["wb", "classic", "cs", "sensors"]);
	});
});

describe("Start Page Sections", function () {
	var sp = OSApp.StartPage;

	it("wbBar() should place depletion and threshold on the bar", function () {
		var bar = sp.wbBar({ taw: 40, raw: 20, d: 10 });

		assert.equal(bar.fill, 25);
		assert.equal(bar.mark, 50);
		assert.isFalse(bar.due);
		assert.equal(bar.state, "irx-ok");
		assert.equal(sp.wbBar({ taw: 40, raw: 20, d: 25 }).state, "irx-due");
		assert.equal(sp.wbBar({ taw: 40, raw: 20, d: 60 }).state, "irx-bad");
		assert.equal(sp.wbBar({ taw: 40, raw: 20, d: 60 }).fill, 100);
		assert.equal(sp.wbBar({ taw: 0, raw: 0, d: 0 }).fill, 0);
	});

	it("shownSensors() should keep the sensors marked to be shown", function () {
		var list = sp.shownSensors([{ nr: 1, show: 1 }, { nr: 2, show: 0 }, { nr: 3, show: 1, enable: 0 }, null, { nr: 4, show: 1, enable: 1 }]);

		assert.deepEqual(list.map(function (s) { return s.nr; }), [1, 4]);
		assert.deepEqual(sp.shownSensors(undefined), []);
	});

	it("runningStations() should list open stations without the masters", function () {
		var ps = [[0, 0, 0], [3, 120, 0], [254, 45, 0], [0, 0, 0]];

		assert.deepEqual(sp.runningStations([0, 1, 1, 1], ps, [4, 0]), [{ sid: 1, pid: 3, remaining: 120 }, { sid: 2, pid: 254, remaining: 45 }]);
		assert.deepEqual(sp.runningStations([0, 0], ps, []), []);
		assert.deepEqual(sp.runningStations(undefined, undefined, undefined), []);
	});
});
