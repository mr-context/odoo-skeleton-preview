# Odoo Skeleton Preview

Shows the shape of the next screen while Odoo is loading it, instead of a white
page. Free and open source: **anyone can install it, use it and modify it**.

*[Version française](README.fr.md)*

![A kanban view: preview on the left, real page on the right](docs/images/kanban.png)
![A list view: preview on the left, real page on the right](docs/images/list.png)

- Announces the real screen from the first visit: its title, columns, cards, fields
  and tabs are read from the description of the view, only the values are grey.
- Works with every view and every module, without any configuration: from the
  second visit on, the preview is the exact shape and colours of the screen.
- Purely cosmetic: depends on `web` only, patches nothing, sends nothing.
- From one record to the next, keeps the form and turns only its values grey.
- Loads the action of a menu when you hover it, so that it opens faster.
- Supports right-to-left languages, mobile and `prefers-reduced-motion`.

## Compatibility

| Odoo | Status |
|---|---|
| 19.0 Community and Enterprise | Tested, branch `19.0` |
| 20.0 Community and Enterprise | Tested, branch `20.0` |
| 17.0, 18.0 | **Not tested yet** |

The dark theme of Enterprise is supported.

Feedback on the untested versions is welcome in the issues.

## Install

1. Get the code:

   ```bash
   git clone -b 19.0 https://github.com/mr-context/odoo-skeleton-preview.git
   ```

2. Add this folder to `addons_path` in your Odoo configuration:

   ```ini
   addons_path = /path/to/odoo/addons,/path/to/odoo-skeleton-preview
   ```

3. Install the module, then restart Odoo:

   ```bash
   ./odoo-bin -c odoo.conf -d YOUR_DATABASE -i skeleton_preview --stop-after-init
   ```

   Or from the interface: *Apps > Update Apps List* (developer mode), remove the
   *Apps* filter, search for "Skeleton Preview" and activate it.

There is nothing to build: the compiled files are included.

## How it works

1. **Startup**: Odoo's script is deferred, and a short inline script draws the
   shape of the requested page and menu when it is known.
2. **Navigation**: it listens to the events of the action manager. The preview is
   immediate when changing menus (Odoo empties the screen), and appears after
   180 ms otherwise. When the header is ready before the data, it stays on the
   empty part only.
3. **First visit**: Odoo receives the description of all the views of an action
   before any data. It is read when it goes by, without any additional request,
   and drawn with its real labels. Lists fade out: the number of records is not
   known yet. Charts and custom views only get a frame.
4. **Learning**: once a screen is stable, its rectangles and vivid colours are
   measured, about 6 ms at a time, and kept in the browser (`localStorage`, 40
   screens). Labels of the interface are kept too, never the data.
5. **Menus**: hovering a menu loads its action in advance (Odoo 19 over HTTPS or
   on localhost).
6. **Filters and pages**: the current data stays visible, dimmed after 300 ms.
7. **Previous and next record**: the form and its labels stay, only the values turn
   grey (after 120 ms) until the new ones are there.

A preview is always removed on error, and after 15 seconds at most.

## Browser console

- Measures: `odoo.skeletonPreview.history`
- Disable on this browser: `localStorage.setItem("skeleton_preview.disabled", 1)`

## Development

- `core/`: the engine, in TypeScript, independent from Odoo
- `skeleton_preview/`: the Odoo module

`skeleton_preview/static/src/core/*.js` is generated. Edit `core/src/`, then:

```bash
cd core
npm install
npm test
npm run build
```

The format of the stored shapes is read in two places: `core/src/store.ts` and the
inline script of `views/webclient_templates.xml`. Change `FORMAT` in both.

## License

[LGPL-3.0](LICENSE)
