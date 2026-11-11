'use strict';
// JSON schemas for ```jarvis-<kind> fenced blocks. `code` kinds carry raw source.

const str = (maxLength = 2000) => ({ type: 'string', maxLength });
const num = { type: 'number' };
const RESULT_TYPES = ['search', 'news', 'youtube', 'images', 'web', 'weather', 'table', 'chart', 'text', 'map', 'model'];

const SCHEMAS = {
  steps: {
    type: 'object',
    required: ['steps'],
    properties: {
      title: str(200),
      current: { type: 'integer', minimum: 1 },
      steps: {
        type: 'array',
        minItems: 1,
        maxItems: 100,
        items: {
          type: 'object',
          required: ['title'],
          properties: {
            title: str(300),
            detail: str(4000),
            done: { type: 'boolean' },
            warning: str(1000),
          },
        },
      },
    },
  },
  diagram: {
    type: 'object',
    required: ['nodes'],
    properties: {
      title: str(200),
      nodes: {
        type: 'array',
        minItems: 1,
        maxItems: 200,
        items: {
          type: 'object',
          required: ['id', 'label'],
          properties: {
            id: str(80),
            label: str(200),
            kind: str(40),
            pins: { type: 'array', maxItems: 80, items: str(40) },
          },
        },
      },
      edges: {
        type: 'array',
        maxItems: 500,
        items: {
          type: 'object',
          required: ['from', 'to'],
          properties: {
            from: str(120),
            to: str(120),
            label: str(120),
            color: str(30),
          },
        },
      },
    },
  },
  bom: {
    type: 'object',
    required: ['items'],
    properties: {
      title: str(200),
      items: {
        type: 'array',
        minItems: 1,
        maxItems: 300,
        items: {
          type: 'object',
          required: ['name', 'qty'],
          properties: {
            name: str(200),
            qty: { type: 'number', minimum: 0 },
            spec: str(500),
            note: str(1000),
          },
        },
      },
    },
  },
  // Result Viewer payload, rendered by type (renderer/ui/results.js); new types can be added there.
  result: {
    type: 'object',
    required: ['type'],
    properties: {
      type: { type: 'string', enum: RESULT_TYPES },
      title: str(200),
      query: str(300),
      spokenSummary: str(600),
      url: str(2000),
      question: str(500),
      markdown: str(30000),
      summary: { type: 'object', properties: { text: str(2000) } },
      items: {
        type: 'array',
        maxItems: 40,
        items: {
          type: 'object',
          properties: {
            title: str(400),
            url: str(2000),
            site: str(120),
            source: str(120),
            snippet: str(800),
            summary: str(800),
            image: str(2000),
            publishedAt: str(60),
            videoId: str(20),
            channel: str(160),
            views: str(60),
            duration: str(30),
          },
        },
      },
      location: str(160),
      current: {
        type: 'object',
        properties: { temp: num, condition: str(120), feelsLike: num, humidity: num, wind: str(60), high: num, low: num },
      },
      hourly: {
        type: 'array',
        maxItems: 48,
        items: { type: 'object', properties: { time: str(20), temp: num, condition: str(80), rain: num } },
      },
      columns: { type: 'array', maxItems: 20, items: str(120) },
      rows: { type: 'array', maxItems: 300, items: { type: 'array', maxItems: 20 } },
      unit: str(40),
      labels: { type: 'array', maxItems: 200, items: str(40) },
      series: {
        type: 'array',
        maxItems: 6,
        items: { type: 'object', required: ['values'], properties: { name: str(80), values: { type: 'array', maxItems: 200, items: num } } },
      },
      lat: { type: 'number', minimum: -90, maximum: 90 },
      lon: { type: 'number', minimum: -180, maximum: 180 },
      zoom: { type: 'integer', minimum: 1, maximum: 19 },
      view3d: { type: 'boolean' },
      satellite: { type: 'boolean' },
      earth: { type: 'boolean' },
      streetview: { type: 'boolean' },
      autoRotate: { type: 'boolean' },
      glb: str(500),
      credit: str(400),
      parts: { type: 'array', maxItems: 300, items: { type: 'object', required: ['shape'], properties: { shape: str(20) } } },
    },
  },
};

SCHEMAS['model-search'] = {
  type: 'object',
  required: ['query'],
  properties: { query: str(120) },
};

SCHEMAS['image-to-3d'] = {
  type: 'object',
  required: ['path'],
  properties: { path: str(500), title: str(120) },
};

SCHEMAS.memory = {
  type: 'object',
  properties: {
    add: { type: 'array', maxItems: 5, items: str(200) },
    forget: { type: 'array', maxItems: 5, items: str(200) },
  },
};

SCHEMAS.reminder = {
  type: 'object',
  properties: {
    add: {
      type: 'array',
      maxItems: 5,
      items: {
        type: 'object',
        required: ['text'],
        properties: {
          text: str(200),
          inSeconds: { type: 'number', minimum: 1, maximum: 31536000 },
          time: str(5),
          date: str(10),
        },
      },
    },
    cancel: { type: 'array', maxItems: 5, items: str(200) },
  },
};

// Software planning diagrams: flowchart / data flow diagram (flow) and entity-relationship (er).
SCHEMAS.flow = {
  type: 'object',
  required: ['nodes'],
  properties: {
    title: str(200),
    type: { enum: ['flowchart', 'dfd'] },
    direction: { enum: ['TB', 'LR'] },
    nodes: {
      type: 'array',
      minItems: 1,
      maxItems: 60,
      items: {
        type: 'object',
        required: ['id', 'label'],
        properties: {
          id: str(60),
          label: str(120),
          shape: { enum: ['start', 'end', 'process', 'decision', 'io', 'external', 'store'] },
        },
      },
    },
    edges: {
      type: 'array',
      maxItems: 150,
      items: {
        type: 'object',
        required: ['from', 'to'],
        properties: { from: str(60), to: str(60), label: str(80) },
      },
    },
  },
};

SCHEMAS.er = {
  type: 'object',
  required: ['entities'],
  properties: {
    title: str(200),
    entities: {
      type: 'array',
      minItems: 1,
      maxItems: 40,
      items: {
        type: 'object',
        required: ['id', 'name'],
        properties: {
          id: str(60),
          name: str(80),
          fields: {
            type: 'array',
            maxItems: 30,
            items: {
              type: 'object',
              required: ['name'],
              properties: { name: str(60), type: str(30), key: { enum: ['pk', 'fk'] } },
            },
          },
        },
      },
    },
    relations: {
      type: 'array',
      maxItems: 80,
      items: {
        type: 'object',
        required: ['from', 'to'],
        properties: {
          from: str(60),
          to: str(60),
          label: str(80),
          fromCard: { enum: ['1', '0..1', 'N', '0..N'] },
          toCard: { enum: ['1', '0..1', 'N', '0..N'] },
        },
      },
    },
  },
};

// Kinds whose body is source code, not JSON.
const CODE_KINDS = new Set(['arduino', 'scad']);

// The block docs are split: PROTOCOL_CORE goes in every system prompt; each BLOCK_EXTRA group is sent once
// (as a message prefix) when a message first looks like that kind of work. Saves tokens in every other chat.
const PROTOCOL_CORE = `
Blocks shown on the HUD (use a fenced code block whose language is jarvis-<kind>). All text the user sees inside a block (titles, labels, steps, summaries) is in Thai:
- \`\`\`jarvis-steps  JSON: {"title"?: string, "current"?: current step number (from 1), "steps": [{"title": string, "detail"?: string, "done"?: boolean, "warning"?: string}]}
- \`\`\`jarvis-reminder JSON: {"add"?: [{"text": string, "inSeconds"?: seconds from now, "time"?: "HH:MM" local 24h (next time it reaches this), "date"?: "YYYY-MM-DD"}], "cancel"?: [words matching the reminder text to cancel]} Use when the user asks for a reminder or timer. A duration ("in 10 minutes") uses inSeconds; a clock time ("3 pm") uses time. Then confirm the time briefly aloud.
- \`\`\`jarvis-memory JSON: {"add"?: [short fact, at most 100 characters], "forget"?: [words matching the item to delete]} Only when the user says remember / forget something. Never remember on your own, never store passwords or secrets. Then confirm briefly aloud.
- \`\`\`jarvis-result JSON - results to view on the big screen (Result Viewer): {"type": "search"|"news"|"youtube"|"images"|"web"|"weather"|"table"|"chart"|"text"|"map"|"model", "title": string, "spokenSummary": "1-3 sentence summary to speak", ...fields by type}
  search: "items": [{"title","url","site"?,"snippet"}] and "summary"?: {"text": "3-5 line summary citing [1] [2] in items order"}
  news: "items": [{"title","url","source","publishedAt": ISO 8601,"summary","image"?: news image URL}] every item needs source and publishedAt; top story first.
  web: opens the real page on screen with a summary made by the app. Use when the user asks to open/view a website or page, or the answer is in one page: "url" and "question"?: the user's question this page should answer (the app reads the page and summarizes it itself, so spokenSummary may be omitted)
  youtube: "items": [{"videoId": 11-char id from youtube.com/watch?v=...,"title","channel","views"?,"duration"?,"publishedAt"?}] the first is the clip that plays; the other 3-5 are Up next.
  images: "items": [{"image": direct image URL,"title","url": source page}] · map: "lat","lon","zoom"?,"location"?
  weather: "location","lat"?,"lon"? (give coordinates to show the rain radar on the map),"current": {"temp","condition","feelsLike"?,"humidity"?,"wind"?,"high"?,"low"?},"hourly": [{"time":"14:00","temp","condition"?,"rain"?: %}]
  table: "columns": [string],"rows": [[value]] · chart: "labels": [string],"series": [{"name","values": [number]}],"unit"? · text: "markdown": long answer
  Use real data from tools (WebSearch / WebFetch) only. Never invent a URL, videoId or image; omit the field if you have none.
Other block kinds exist for diagrams (jarvis-diagram, jarvis-flow, jarvis-er, jarvis-bom), board and 3D-print code (jarvis-arduino, jarvis-scad) and 3D (jarvis-model-search, jarvis-image-to-3d, 3D/Earth/Street View maps, result type "model"). Their exact format is sent to you in the user's message when the request calls for them; do not guess it.
A block must be valid JSON (except arduino/scad) and closed with \`\`\` on its own line. Text inside a block is not read aloud.
`.trim();

const BLOCK_EXTRA = {
  diagram: `
Diagram blocks:
- \`\`\`jarvis-diagram JSON: {"title"?: string, "nodes": [{"id": string, "label": string, "kind"?: "board"|"sensor"|"actuator"|"power"|"other", "pins"?: [string]}], "edges": [{"from": "nodeId.pin or nodeId", "to": "...", "label"?: string, "color"?: string}]}
- \`\`\`jarvis-flow JSON (software flowchart / Data Flow Diagram for system planning, not an electronic circuit): {"title"?: string, "type"?: "flowchart"|"dfd", "direction"?: "TB"|"LR", "nodes": [{"id": string, "label": string, "shape"?: "start"|"end"|"process"|"decision"|"io"|"external"|"store"}], "edges": [{"from": nodeId, "to": nodeId, "label"?: string}]} flowchart uses start/process/decision/io/end (put "ใช่"/"ไม่ใช่" labels on decision edges). DFD uses external (user / outside system), process, store (data store), and edge labels name the data that flows.
- \`\`\`jarvis-er JSON (ER diagram): {"title"?: string, "entities": [{"id": string, "name": string, "fields"?: [{"name": string, "type"?: string, "key"?: "pk"|"fk"}]}], "relations": [{"from": entityId, "to": entityId, "label"?: string, "fromCard"?: "1"|"0..1"|"N"|"0..N", "toCard"?: "1"|"0..1"|"N"|"0..N"}]} fromCard is how many on the from side per one on the to side.
- \`\`\`jarvis-bom JSON: {"title"?: string, "items": [{"name": string, "qty": number, "spec"?: string, "note"?: string}]}
`.trim(),
  code: `
Code blocks (plain code, not JSON):
- \`\`\`jarvis-arduino  plain Arduino (.ino) code
- \`\`\`jarvis-scad     plain OpenSCAD code
`.trim(),
  three_d: `
3D blocks:
- \`\`\`jarvis-model-search JSON: {"query": short English search words, e.g. "sports car", "robot dog"} Use when the user wants a realistic 3D model of a real thing (car, animal, building, character, object). The app searches and downloads a real model from Sketchfab and shows it; never send jarvis-result instead and never write a glb field yourself. Say briefly that you are looking for the model. Strict rule: every 3D model must come from Sketchfab through this block. Never build one yourself with a parts model or jarvis-scad, except when (1) Sketchfab was searched and has no suitable model, or (2) the Sketchfab API is not connected (no token); then tell the user first why you build it yourself.
- \`\`\`jarvis-image-to-3d JSON: {"path": full path of the jpg/png/webp image the user attached or named, "title"?: name} Use when the user asks to turn an image into a 3D model. The app asks the user to confirm before sending the image to an outside service (Hugging Face) and shows the model itself. Only for images the user asked to convert, never other files. Say briefly that it is converting and may take several minutes.
- jarvis-result map extras: "view3d"?: true when the user wants 3D (buildings/mountains, true-color satellite imagery automatically),"satellite"?: boolean,"earth"?: true when the user wants Google Earth style (realistic 3D photos),"streetview"?: true when the user wants real street imagery / Street View / walking a street (no key needed)
- jarvis-result model: a 3D model that can be rotated, for when the user wants to see a design/piece in 3D: "parts": [{"shape":"box"|"cylinder"|"cone"|"sphere"|"torus"|"capsule"|"extrude","color":"#rrggbb","position":[x,y,z],"rotation":[degrees x,y,z],"metalness"?:0-1,"roughness"?:0-1,"opacity"?:0-1,"emissive"?:"#rrggbb"} plus box: "size":[width,height,depth],"radius"?: rounded corners · cylinder: "radius","radiusTop"?,"height" · cone: "radius","height" · sphere: "radius" · torus: "radius","tube" · capsule: "radius","length" · extrude: "points":[[x,y]...] closed outline,"holes"?:[{"cx","cy","r"} or [[x,y]...]],"depth","bevel"?] Y axis points up, overall size about 1-10 units,"autoRotate"?: boolean
`.trim(),
};

/** Everything in one string (docs and tests); the system prompt only carries PROTOCOL_CORE. */
const PROTOCOL_DOC = [PROTOCOL_CORE, ...Object.values(BLOCK_EXTRA)].join('\n');

module.exports = { SCHEMAS, CODE_KINDS, PROTOCOL_DOC, PROTOCOL_CORE, BLOCK_EXTRA };
