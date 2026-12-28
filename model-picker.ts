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
	items: { label: string; detail: string; model?: { provider: string; id: string } }[],
	current: number,
	start: number,
	search?: { query?: string },
) {
	return ctx.ui.custom<number | undefined>((ui, theme, _keys, done) => {
		const rows = items.map(({ label, detail, model }, index) => {
			const provider = model ? singleLine(stripControl(model.provider)) : "";
			const text = model ? `${label} ${provider}/${model.id}`.toLowerCase() : "";
			return { index, label: label + (index === current ? " (current)" : ""), provider, detail, text };
		});
		const labelWidth = Math.max(...rows.map(row => visibleWidth(row.label)));
		const providerWidth = Math.max(...rows.map(row => visibleWidth(row.provider)));
		const filter = () => {
			const query = search?.query?.trim().toLowerCase();
			return query ? rows.filter(row => row.text.includes(query)) : rows;
		};
		let visible = filter();
		let selected = Math.max(0, visible.indexOf(rows[start]));
		const pageSize = () => Math.max(1, Math.min(9, ui.size().rows - (search ? 9 : 8)));
		return {
			render(width) {
				const size = pageSize();
				const first = selected - selected % size;
				const lines = [theme.bold(truncate(`  ${title}`, width))];
				const searching = search?.query !== undefined;
				if (search) lines.push(truncate(`  Search: ${searching ? search.query + "▏" : "Type a model or provider"}`, width));
				lines.push("");
				if (!visible.length) lines.push(truncate("  No matches. Press Esc to clear search.", width));
				const column = Math.min(labelWidth, Math.max(8, width - providerWidth - 7));
				for (let i = first; i < Math.min(first + size, visible.length); i++) {
					const { label, provider, detail } = visible[i];
					const active = i === selected;
					const prefix = `${active ? "›" : " "} ${i - first + 1}. `;
					const name = prefix + truncate(label, column, "…", true);
					const source = provider ? `  ${provider}` : "";
					const info = detail && width >= column + providerWidth + 18
						? " ".repeat(providerWidth - visibleWidth(provider) + 2) + detail : "";
					lines.push(active
						? theme.inverse(theme.fg("accent", truncate(name + source + info, width, "…", true)))
						: truncate(name + source + theme.fg("muted", info), width));
				}
				const pages = visible.length > size ? `   ←→ page ${first / size + 1}/${Math.ceil(visible.length / size)}` : "";
				const hint = searching ? "Enter select   Esc clear" : `Enter or number select   Esc ${search ? "cancel" : "back"}`;
				lines.push("", theme.fg("muted", truncate(`  ↑↓ move   ${hint}${pages}`, width)));
				return lines;
			},
			handleInput(data) {
				const key = decodeKey(data, { kitty: true, backspaceIsCtrl: false });
				if (!key || key.kind === "release") return;
				if (search) {
					if (key.id === "escape" && search.query !== undefined) search.query = undefined;
					else if (key.id === "backspace" && search.query !== undefined) search.query = search.query.replace(/.$/u, "") || undefined;
					else if (key.id === "/" && search.query === undefined) search.query = "";
					else if (key.text && (search.query !== undefined || !/^[1-9]$/.test(key.text))) {
						search.query = (search.query ?? "") + key.text;
					} else return navigate(key.id);
					visible = filter();
					selected = search.query === undefined ? Math.max(0, start) : 0;
					return;
				}
				navigate(key.id);
			},
		};

		function navigate(id: string) {
			if (id === "escape") return done(undefined);
			if (!visible.length) return;
			const size = pageSize();
			switch (id) {
				case "enter": return done(visible[selected].index);
				case "up": selected = (selected + visible.length - 1) % visible.length; break;
				case "down": selected = (selected + 1) % visible.length; break;
				case "left": case "pageUp": selected = Math.max(0, selected - size); break;
				case "right": case "pageDown": selected = Math.min(visible.length - 1, selected + size); break;
				default: {
					const n = Number(id);
					const index = selected - selected % size + n - 1;
					if (n >= 1 && n <= size && index < visible.length) done(visible[index].index);
				}
			}
		}
	});
}

type Provider = { auth?: string; models?: { id: string }[] };

async function configuredProviders(ctx: ExtensionCommandContext): Promise<Record<string, Provider>> {
	if (ctx.modelRegistry.mirrorInputs().ignoreLocalModelConfig) return {};
	const file = Bun.file(ctx.modelRegistry.modelsConfigPath());
	try {
		const config = Bun.YAML.parse(await file.text()) as { providers?: Record<string, Provider> } | null;
		return config?.providers ?? {};
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
			ctx.ui.notify("Cannot read models.yml. Check the file to show models with auth: none.", "warning");
		}
		return {};
	}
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
			const providers = await configuredProviders(ctx);
			const order = [...codex.keys()];
			const models = ctx.models.list().filter(({ provider, id }) => {
				const config = providers[provider];
				if (config?.auth === "none") {
					return Array.isArray(config.models) && config.models.some(model => model?.id === id);
				}
				return loggedIn.has(provider) || ctx.modelRegistry.hasCommandBackedApiKey(provider);
			}).map(model => {
				const id = model.provider === "openai-codex" ? model.id : "";
				const rank = codex.has(id) ? order.indexOf(id) : order.length;
				const context = model.contextWindow ? `${model.contextWindow.toLocaleString()} tokens` : "";
				const detail = model.description || codex.get(id) || context;
				return { model, rank, label: singleLine(stripControl(model.name)), detail: singleLine(stripControl(detail)) };
			}).sort((a, b) => a.rank - b.rank);
			if (!models.length) return ctx.ui.notify("No models available. Connect a provider with /login.", "warning");
			const active = ctx.models.current();
			const current = models.findIndex(({ model }) => model.provider === active?.provider && model.id === active.id);
			let start = current;
			const search: { query?: string } = {};
			while (true) {
				const index = await choose(ctx, "Select Model and Effort", models, current, start, search);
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
					const choice = await choose(ctx, `Select Effort · ${label}`, choices, index === current ? previous : -1, initial);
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
