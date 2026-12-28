# Simple Model Picker

Type `/model` in [Oh My Pi](https://github.com/can1357/oh-my-pi) to choose a model and reasoning effort from a numbered, Codex-style menu. The picker lists available models from providers signed in through `/login` and providers with a command-backed API key in `models.yml`. For providers with `auth: none`, it shows only the model IDs you explicitly list under that provider’s `models` in `models.yml`. It marks the current selection.

## Install from the OMP marketplace

Run these commands in OMP:

```text
/marketplace add katsuotz/simple-model-picker
/marketplace install simple-model-picker@katsuotz
```

Restart OMP, then type `/model`. If you previously installed the extension manually, move that copy out of your `extensions/` directory before restarting so OMP loads the picker only once.

### Manual installation

Alternatively, copy [model-picker.ts](./model-picker.ts) into `~/.omp/agent/extensions/` for your default profile, or `.omp/extensions/` in the directory where you launch OMP for a single project. Create the directory if needed, then run `/reload` or restart OMP.

To try it for one session instead, run this from the repository root:

```sh
omp --extension ./model-picker.ts
```

Tested with OMP 19.8.14. No separate dependency installation is needed.

## Choose a model

1. Enter `/model` or `/pick`.
2. Each row shows the model and provider. Type to filter by name, ID, or provider. Press **/** first for a search starting with a number. **Backspace** edits the query and **Esc** clears it.
3. Use **↑ / ↓** and **Enter** to select a result, or **← / →** to change pages. Outside search, press a number to select a row on the current page.
4. If the model offers adjustable reasoning effort, choose a level. Otherwise, the model switches immediately.

**Esc** returns from the effort menu to the same results. Press **Esc** with search closed to cancel without changing the session.

## Built-in commands

- `/models` opens OMP’s original picker, including model roles.
- `/model <provider>/<id>` switches directly using OMP’s built-in command.

Only bare `/model` in the interactive composer is redirected. OMP supports one submit transform at a time, so another extension that sets one can override this shortcut. `/pick` opens the picker directly.
