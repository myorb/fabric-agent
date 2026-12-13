import * as fabricModule from "fabric";
import type { FabricObject, StaticCanvas } from "fabric";

import { fromFabricJSON, type FromFabricOptions } from "./from-fabric.js";
import { applyOps, type ApplyResult, type OperationInput } from "./ops.js";
import type { DesignDoc, ElementOf } from "./schema.js";
import { createDesignTools, type DesignTools, type DesignToolsOptions } from "./tools.js";
import { elementToFabric, toFabricJSON, type Serialized, type ToFabricOptions } from "./to-fabric.js";

/**
 * Live binding between a fabric canvas and a design: read the canvas as a design, apply
 * operations to it, and hand an agent tools that edit what the user sees. Changes are synced
 * per object by id, so untouched objects (and the user's selection of them) stay as they are.
 *
 * Import from "@myorb/fabric-agent/canvas". Works with fabric 6 and 7.
 */

type Fabric = typeof fabricModule;

/** fabric drops unknown keys from toObject(); this keeps element ids. Idempotent. */
export const registerIdProperty = (fabric: Pick<Fabric, "FabricObject"> = fabricModule) => {
  const props = fabric.FabricObject.customProperties ?? [];
  if (!props.includes("id")) fabric.FabricObject.customProperties = [...props, "id"];
  if (!fabric.FabricObject.customProperties.includes("name")) fabric.FabricObject.customProperties = [...fabric.FabricObject.customProperties, "name"];
};

export type BindOptions = FromFabricOptions &
  ToFabricOptions & {
    /** Pass the fabric module if your app uses a separate copy (e.g. fabric/node). */
    fabric?: Fabric;
  };

const keyOf = (o: Serialized | FabricObject, artboardName?: string) => {
  const id = (o as { id?: unknown }).id;
  if (typeof id === "string") return id;
  const name = (o as { name?: unknown }).name;
  return artboardName && name === artboardName ? `__artboard:${name}` : undefined;
};

export const bindCanvas = (canvas: StaticCanvas, options: BindOptions = {}) => {
  const fabric = options.fabric ?? fabricModule;
  registerIdProperty(fabric);

  const read = (): DesignDoc =>
    fromFabricJSON(canvas.toObject(), {
      ...options,
      width: options.width ?? canvas.width,
      height: options.height ?? canvas.height,
    });

  /** Fixes images whose intrinsic size was unknown, now that they have loaded. */
  const settleImage = (obj: FabricObject, doc: DesignDoc) => {
    if (!(obj instanceof fabric.FabricImage)) return;
    const el = doc.elements.find((e) => e.id === (obj as { id?: unknown }).id) as ElementOf<"image"> | undefined;
    if (!el || el.kind !== "image" || el.crop || (el.naturalWidth && el.naturalHeight)) return;
    const img = obj.getElement() as HTMLImageElement;
    const natural = { width: img.naturalWidth || img.width, height: img.naturalHeight || img.height };
    if (!natural.width || !natural.height) return;
    const { type: _t, src: _s, ...props } = elementToFabric({ ...el, naturalWidth: natural.width, naturalHeight: natural.height });
    obj.set(props as Partial<FabricObject>);
    obj.setCoords();
  };

  /** Makes the canvas show `next`, replacing only objects whose serialized form changed. */
  const sync = async (next: DesignDoc, previous: DesignDoc = read()) => {
    const artboardName = toFabricJSON(next, options).objects.find((o) => typeof o.id !== "string")?.name as string | undefined;
    const before = new Map(toFabricJSON(previous, options).objects.map((o) => [keyOf(o, artboardName), JSON.stringify(o)]));
    const target = toFabricJSON(next, options);
    const live = new Map(canvas.getObjects().map((o) => [keyOf(o, artboardName), o]));
    const active = "getActiveObjects" in canvas ? (canvas as fabricModule.Canvas).getActiveObjects() : [];

    const ordered: FabricObject[] = [];
    const fresh: FabricObject[] = [];
    for (const s of target.objects) {
      const key = keyOf(s, artboardName);
      const existing = key ? live.get(key) : undefined;
      if (existing && before.get(key) === JSON.stringify(s)) {
        ordered.push(existing);
        continue;
      }
      const [obj] = (await fabric.util.enlivenObjects([s])) as FabricObject[];
      if (!obj) continue;
      settleImage(obj, next);
      ordered.push(obj);
      fresh.push(obj);
    }

    const keep = new Set(ordered);
    const dropped = canvas.getObjects().filter((o) => !keep.has(o));
    if (active.some((o) => !keep.has(o)) && "discardActiveObject" in canvas) (canvas as fabricModule.Canvas).discardActiveObject();
    if (dropped.length) canvas.remove(...dropped);
    if (fresh.length) canvas.add(...fresh);
    ordered.forEach((obj, i) => canvas.moveObjectTo(obj, i));

    if (target.background !== undefined) {
      const bg = target.background;
      canvas.backgroundColor =
        bg && typeof bg === "object"
          ? (new fabric.Gradient(bg as ConstructorParameters<typeof fabric.Gradient>[0]) as typeof canvas.backgroundColor)
          : ((bg as string | null) ?? "");
    }
    canvas.requestRenderAll();
  };

  return {
    /** The canvas as a design. */
    read,
    /** Replaces the canvas content with a design. */
    load: (doc: DesignDoc) => sync(doc),
    /** Applies operations to the canvas. Nothing changes if any operation fails. */
    apply: async (ops: OperationInput[]): Promise<ApplyResult> => {
      const previous = read();
      const result = applyOps(previous, ops);
      if (result.ok) await sync(result.doc, previous);
      return result;
    },
    /**
     * Agent tools that read and write this canvas. Each call starts from the canvas's current
     * state, so edits the user makes between calls are respected.
     */
    tools: (toolOptions: Omit<DesignToolsOptions, "doc"> = {}): DesignTools => {
      const tools = createDesignTools({
        ...toolOptions,
        doc: read(),
        onChange: async (doc, change) => {
          await sync(doc);
          await toolOptions.onChange?.(doc, change);
        },
      });
      const execute: DesignTools["execute"] = async (name, input) => {
        tools.setDoc(read());
        return tools.execute(name, input);
      };
      return Object.create(tools, { execute: { value: execute } }) as DesignTools;
    },
  };
};

export type CanvasBinding = ReturnType<typeof bindCanvas>;

export type RenderOptions = {
  format?: "png" | "jpeg";
  /** Output scale, e.g. 2 for retina. */
  multiplier?: number;
  quality?: number;
  /** Use `await import("fabric/node")` on a server. Defaults to the browser build. */
  fabric?: Fabric;
};

/** Renders a design to a data URL. Pair with the tools' `render` option to let a model see its work. */
export const renderToDataURL = async (doc: DesignDoc, options: RenderOptions = {}) => {
  const fabric = options.fabric ?? fabricModule;
  registerIdProperty(fabric);
  const canvas = new fabric.StaticCanvas(undefined, { width: doc.artboard.width, height: doc.artboard.height, renderOnAddRemove: false });
  try {
    await canvas.loadFromJSON(toFabricJSON(doc, { artboard: { mode: "background" } }));
    canvas.renderAll();
    return canvas.toDataURL({ format: options.format ?? "png", multiplier: options.multiplier ?? 1, quality: options.quality ?? 0.92, enableRetinaScaling: false });
  } finally {
    void canvas.dispose();
  }
};

/** `renderToDataURL` shaped for `createDesignTools({ render })`. */
export const renderForTools = (options: RenderOptions = {}) => async (doc: DesignDoc) => {
  const url = await renderToDataURL(doc, options);
  const comma = url.indexOf(",");
  return { mimeType: url.slice(5, url.indexOf(";")), data: url.slice(comma + 1) };
};
