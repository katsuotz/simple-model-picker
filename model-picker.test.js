import { expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// OMP supplies these TUI modules at runtime. Drive the picker with decoded keys and plain text.
mock.module("@oh-my-pi/pi-tui/driver/input/keys", () => ({
	decodeKey: id => ({ id, kind: "press", text: id.length === 1 ? id : undefined }),
}));
mock.module("@oh-my-pi/pi-tui/text/sanitize", () => ({ singleLine: String, stripControl: String }));
mock.module("@oh-my-pi/pi-tui/text/width", () => ({
	visibleWidth: text => text.length,
	truncate: (text, width, _ellipsis, pad) => pad ? text.slice(0, width).padEnd(width) : text.slice(0, width),
}));
const { default: picker } = await import("./model-picker.ts");

const alpha = { provider: "alpha", name: "Shared", id: "v1" };
const beta = { provider: "beta", name: "Shared", id: "v2.5" };
const login = { type: "api_key", source: "login" };
const accounts = [
	{ provider: "alpha", credential: { type: "oauth" } },
	{ provider: "beta", credential: login },
	{ provider: "local", credential: login },
	{ provider: "imported", credential: { type: "api_key" } },
];

async function pick(models, screens, saved = accounts, commandProvider, configPath) {
	let handler, selected, effort, warning;
	picker({
		on() {},
		registerCommand: (_, command) => { handler = command.handler; },
		setModel: model => { selected = model; return true; },
		getThinkingLevel: () => effort,
		setThinkingLevel: level => { effort = level; },
	});
	const ui = {
		notify(message, level) { if (level === "warning") warning = message; },
		custom(build) {
			let result, closed = false;
			const menu = build({ size: () => ({ rows: 24 }) }, { bold: String, fg: (_, s) => s, inverse: String }, {}, value => {
				closed = true;
				result = value;
			});
			screens.shift()({
				view: (width = 100) => menu.render(width).join("\n"),
				press(...keys) {
					for (const key of keys) {
						expect(closed).toBe(false);
						menu.handleInput(key);
					}
				},
			});
			expect(closed).toBe(true);
			return result;
		},
	};
	await handler("", {
		hasUI: true, ui, models: { list: () => models, current: () => undefined },
		modelRegistry: {
			mirrorInputs: () => ({ ignoreLocalModelConfig: !configPath }),
			modelsConfigPath: () => configPath,
			hasCommandBackedApiKey: provider => provider === commandProvider,
			authStorage: {
				credentials: { poll: async () => {}, list: () => saved },
				keys: { keyless: provider => provider === "local" },
			},
		},
	});
	expect(screens).toHaveLength(0);
	return { selected, effort, warning };
}

test("a command-backed API key makes a model searchable without a stored login", async () => {
	const qwen = { provider: "strata-funnel", name: "Qwen4 35B", id: "Qwen4-35B-A3B-IQ3_S" };
	const result = await pick([alpha, qwen], [({ view, press }) => {
		expect(view()).not.toContain("alpha");
		press(..."qwen");
		expect(view()).toMatch(/Qwen4 35B +strata-funnel/);
		press("enter");
	}], [], qwen.provider);
	expect(result.selected).toBe(qwen);
});

test("only declared auth: none models join the signed-in and command-backed results", async () => {
	const dir = mkdtempSync(join(tmpdir(), "picker-"));
	const path = join(dir, "models.yml");
	const local = { provider: "strata", name: "Qwen local", id: "qwen4" };
	const funnel = { ...local, provider: "strata-funnel", name: "Qwen Funnel" };
	try {
		await Bun.write(path, `providers:
  strata:
    auth: none
    models: [{ id: qwen4 }]
  beta:
    auth: none
  other:
    auth: apiKey
    models: [{ id: qwen4 }]
`);
		const result = await pick([
			alpha, beta, local, funnel, { ...local, id: "auto", name: "Discovered" },
			{ ...local, provider: "other" }, { ...local, provider: "unknown" },
		], [({ view, press }) => {
			expect(view()).toContain("alpha");
			expect(view()).not.toMatch(/Discovered|beta|other|unknown/);
			press(..."qwen");
			expect(view()).toMatch(/Qwen local +strata /);
			expect(view()).toMatch(/Qwen Funnel +strata-funnel/);
			press("enter");
		}], accounts, funnel.provider, path);
		expect(result.selected).toBe(local);
	} finally {
		rmSync(dir, { recursive: true });
	}
});

test("identical names show their provider and unrelated credential sources stay hidden", async () => {
	const others = ["local", "env", "imported"].map(provider => ({ ...alpha, provider }));
	const result = await pick([alpha, ...others, beta], [({ view, press }) => {
		const menu = view(32);
		expect(menu).toMatch(/Shared +alpha/);
		expect(menu).toMatch(/Shared +beta/);
		expect(menu).not.toMatch(/local|env|imported/);
		press("2");
	}]);
	expect(result.selected).toBe(beta);
});

test("no login offers /login instead of the model menu", async () => {
	const result = await pick([alpha], [], []);
	expect(result.warning).toContain("/login");
});

test("provider and ID search accepts digits and selects the original model", async () => {
	const result = await pick([alpha, beta], [({ view, press }) => {
		press(..."BeTa/v2.5");
		expect(view()).not.toContain("alpha");
		expect(view()).toMatch(/Shared +beta/);
		press("enter");
	}]);
	expect(result.selected).toBe(beta);
});

test("empty results ignore navigation and Enter; Backspace and Esc recover", async () => {
	const result = await pick([alpha, beta], [({ view, press }) => {
		press(..."/2x", "up", "down", "enter");
		expect(view()).toContain("No matches");
		press("backspace");
		expect(view()).toMatch(/Shared +beta/);
		expect(view()).not.toContain("alpha");
		press("escape");
		expect(view()).toMatch(/Shared +alpha/);
		press("escape");
	}]);
	expect(result.selected).toBeUndefined();
});

test("paging filtered names and returning from effort keep the selected result", async () => {
	const models = [alpha, ...Array.from({ length: 10 }, (_, i) => ({
		...beta, name: `Other ${i}`, id: `id-${i}`, reasoning: true,
		thinking: { requiresEffort: true, efforts: ["low", "high"] },
	}))];
	const result = await pick(models, [
		({ press }) => press(..."other", "right", "enter"),
		({ press }) => press("escape"),
		({ view, press }) => {
			expect(view()).toContain("Search: other");
			expect(view()).toMatch(/› 1\. Other 9 +beta/);
			press("enter");
		},
		({ press }) => press("2"),
	]);
	expect(result.selected).toBe(models[10]);
	expect(result.effort).toBe("high");
});
