# OMP Model Picker

Type `/model` in [Oh My Pi](https://github.com/can1357/oh-my-pi) to choose a model and reasoning effort from a numbered, Codex-style menu. The picker lists models available to your session and marks the current selection.

## Install

Copy [model-picker.ts](./model-picker.ts) into `~/.omp/agent/extensions/` for your default profile, or `.omp/extensions/` in the directory where you launch OMP for a single project. Create the directory if needed, then run `/reload` or restart OMP.

To try it for one session instead, run this from the repository root:

```sh
omp --extension ./model-picker.ts
```

Tested with OMP 19.8.14. No separate dependency installation is needed.

## Choose a model

1. Enter `/model` or `/pick`.
2. Press a number to select a row on the current page, or use **↑ / ↓** and **Enter**. Use **← / →** to change pages.
3. If the model offers adjustable reasoning effort, choose a level. Otherwise, the model switches immediately.

**Esc** returns from the effort menu to the model list. Press **Esc** in the model list to cancel without changing the session.

## Built-in commands

- `/models` opens OMP’s original picker, including model roles.
- `/model <provider>/<id>` switches directly using OMP’s built-in command.

Only bare `/model` in the interactive composer is redirected. OMP supports one submit transform at a time, so another extension that sets one can override this shortcut. `/pick` opens the picker directly.
