# Existing editors

fabric-agent is designed to be added to an editor that already stores fabric JSON, without migrating saved designs.

## Load a saved design, let a model change it, save it back

```ts
import { createDesignTools, fromFabricJSON, toFabricJSON } from "@myorb/fabric-agent";

const saved = await db.projects.find(id);          // fabric canvas JSON
const doc = fromFabricJSON(saved.json, { width: saved.width, height: saved.height });

const tools = createDesignTools({
  doc,
  onChange: (next) => db.projects.update(id, { json: toFabricJSON(next) }),
});
```

The JSON written back has the same artboard setup, version and canvas keys, and keeps every property the model didn't touch.

## Checklist

**Artboard rect.** If your editor draws the page as a locked `Rect` (often named `"clip"`), import with the default `artboard: "auto"`, or `{ name: "yourName" }` for another name. Element coordinates become relative to the page, and the rect's position is restored on export. See [Artboards](/guide/converting#artboards).

**Origins.** fabric 6+ defaults to center origins; many editors set top-left globally. Neither matters: fabric-agent reads whatever origin each object has, and writes explicit top-left origins.

**Ids.** Register `id` as a custom property so ids survive your own saves:

```ts
import { registerIdProperty } from "@myorb/fabric-agent/canvas";
registerIdProperty();
```

Without it, ids are regenerated on every import. They stay stable as long as the object order doesn't change, but stable ids let a model refer to elements across turns reliably.

**Custom properties.** Keys your editor adds (text effects, layer metadata, `linkData`) end up in `fabricProps` and are written back unchanged. The model doesn't see them. To let the model change one, map it to a real field in your own wrapper, or update it in `onChange`.

**Custom classes and groups.** These become `raw` elements. The model can move, fade, hide or remove them, and they're written back verbatim otherwise. See [Known limitations](/guide/limitations) for the full list.

**Fonts.** The model can set any `fontFamily`. Give it your font list in the prompt, such as "Use only: Inter, Montserrat, Playfair Display", and load web fonts before rendering.

## Replacing a "spec → fabric" step

If your app already asks a model for its own layout JSON and converts it to fabric, `DesignDocSchema` (zod) can serve as that schema for structured outputs, and `toFabricJSON` replaces the converter. Ids then come for free, so follow-up edits can use `design_edit` instead of generating the whole design again.

```ts
import { z } from "zod";
import { DesignDocSchema } from "@myorb/fabric-agent";

const jsonSchema = z.toJSONSchema(DesignDocSchema.omit({ meta: true }), { io: "input" });
```
