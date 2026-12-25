import type { ThinkingLevel } from "@oh-my-pi/pi-agent-core";
import type { ExtensionAPI, ExtensionCommandContext } from "@oh-my-pi/pi-coding-agent";
import { decodeKey } from "@oh-my-pi/pi-tui/driver/input/keys";
import { singleLine, stripControl } from "@oh-my-pi/pi-tui/text/sanitize";
import { truncate, visibleWidth } from "@oh-my-pi/pi-tui/text/width";

const codex = new Map([
	["gpt-6.3-astra", "Our most capable and intuitive model."],
	["gpt-6.2-astra", "Previous generation model for complex coding and professional work."],
	["gpt-6.2-sol", "Fast, go-to model for coding and everyday work."],
	["gpt-6.1-terra", "Efficient model that excels at visual understanding and computer use."],
	["gpt-6.1-sol", "Previous generation model for coding and everyday work."],
	["gpt-6-astra", "Previous generation model for complex coding and professional work."],
	["gpt-6-sol", "Legacy model for coding and everyday work."],
	["gpt-6-luna", "Fast and affordable model for easier tasks."],
]);

const effortHints: Record<string, string> = {
	off: "Disable reasoning.", minimal: "Quick replies with minimal reasoning.",
	low: "Fast responses for straightforward tasks.", medium: "Balance speed and reasoning depth.",
	high: "Deeper reasoning for complex tasks.", xhigh: "Extra reasoning for difficult problems.",
	max: "Maximum reasoning depth.", persistent: "Sustained reasoning for long tasks.",
};

function choose(
	ctx: ExtensionCommandContext,
	title: string,
	items: { label: string; detail: string }[],
	current: number,
	start: number,
	back = false,
) {
	return ctx.ui.custom<number | undefined>((ui, theme, _keys, done) => {
		let selected = Math.max(0, start);
		const labels = items.map((item, i) => item.label + (i === current ? " (current)" : ""));
		const column = Math.max(...labels.map(visibleWidth)) + 2;
		const pageSize = () => Math.max(1, Math.min(9, ui.size().rows - 8));
		return {
			render(width) {
				const size = pageSize();
				const first = selected - selected % size;
				const lines = [theme.bold(truncate(`  ${title}`, width)), ""];
				for (let i = first; i < Math.min(first + size, items.length); i++) {
					const active = i === selected;
					const prefix = `${active ? "›" : " "} ${i - first + 1}. `;
					const name = prefix + labels[i];
					const detail = width >= column + 18 ? " ".repeat(column - visibleWidth(labels[i])) + items[i].detail : "";
					lines.push(active
						? theme.inverse(theme.fg("accent", truncate(name + detail, width, "…", true)))
						: truncate(name + theme.fg("muted", detail), width));
				}
				const pages = items.length > size ? `   ←→ page ${first / size + 1}/${Math.ceil(items.length / size)}` : "";
				lines.push("", theme.fg("muted", truncate(`  ↑↓ move   Enter or number select   Esc ${back ? "back" : "cancel"}${pages}`, width)));
				return lines;
			},
			handleInput(data) {
				const key = decodeKey(data, { kitty: true, backspaceIsCtrl: false });
				if (!key || key.kind === "release") return;
				const size = pageSize();
				switch (key.id) {
					case "escape": return done(undefined);
					case "enter": return done(selected);
					case "up": selected = (selected + items.length - 1) % items.length; break;
					case "down": selected = (selected + 1) % items.length; break;
					case "left": case "pageUp": selected = Math.max(0, selected - size); break;
					case "right": case "pageDown": selected = Math.min(items.length - 1, selected + size); break;
					default: {
						const n = Number(key.id);
						const index = selected - selected % size + n - 1;
						if (n >= 1 && n <= size && index < items.length) done(index);
					}
				}
			},
		};
	});
}

export default function (pi: ExtensionAPI) {
	pi.on("session_start", (_event, ctx) => {
		ctx.ui.composer?.setSubmitTransform(text => text.trim() === "/model" ? "/pick" : text);
	});

	pi.registerCommand("pick", {
		description: "Select model and reasoning effort",
		async handler(_args, ctx) {
			if (!ctx.hasUI) return ctx.ui.notify("/pick requires an interactive terminal.", "error");
			const { credentials, keys } = ctx.modelRegistry.authStorage;
			await credentials.poll();
			const loggedIn = new Set<string>();
			for (const { provider, credential } of credentials.list()) {
				if (credential.type === "oauth" || (credential.source === "login" && !keys.keyless(provider))) {
					loggedIn.add(provider);
				}
			}
			const order = [...codex.keys()];
			const models = ctx.models.list().filter(model => loggedIn.has(model.provider)).map(model => {
				const id = model.provider === "openai-codex" ? model.id : "";
				const rank = codex.has(id) ? order.indexOf(id) : order.length;
				const context = model.contextWindow ? ` · ${model.contextWindow.toLocaleString()} tokens` : "";
				const detail = model.description || codex.get(id) || model.provider + context;
				return { model, rank, label: singleLine(stripControl(model.name)), detail: singleLine(stripControl(detail)) };
			}).sort((a, b) => a.rank - b.rank);
			if (!models.length) return ctx.ui.notify("No models available. Connect a provider with /login.", "warning");
			const active = ctx.models.current();
			const current = models.findIndex(({ model }) => model.provider === active?.provider && model.id === active.id);
			let start = current;
			while (true) {
				const index = await choose(ctx, "Select Model and Effort", models, current, start);
				if (index === undefined) return;
				start = index;
				const { model, label } = models[index];
				const thinking = model.thinking;
				let effort: ThinkingLevel | undefined;
				if (model.reasoning && thinking?.efforts.length) {
					const levels: readonly ThinkingLevel[] = thinking.requiresEffort && !thinking.suppressWhenOff
						? thinking.efforts : ["off", ...thinking.efforts];
					const activeLevel = pi.getThinkingLevel();
					const previous = levels.findIndex(level => level === activeLevel);
					const initial = previous >= 0 ? previous : levels.findIndex(level => level === thinking.defaultLevel);
					const choices = levels.map(level => ({
						label: level === "xhigh" ? "Extra high" : level[0].toUpperCase() + level.slice(1),
						detail: effortHints[level],
					}));
					const choice = await choose(ctx, `Select Effort · ${label}`, choices, index === current ? previous : -1, initial, true);
					if (choice === undefined) continue;
					effort = levels[choice];
				}
				if (index !== current && !(await pi.setModel(model))) return ctx.ui.notify(`No credentials for ${model.provider}. Use /login.`, "error");
				if (effort !== undefined) pi.setThinkingLevel(effort);
				ctx.ui.notify(effort ? `${label} · ${pi.getThinkingLevel()}` : label, "info");
				return;
			}
		},
	});
}
