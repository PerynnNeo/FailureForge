/** Closed-form reference solutions and a fixed-step integration of the lift fixture.
 * The CPU engineering/packaging_lift modules define the corresponding model contracts.
 * Browser runs have their own solver identity and never inherit recorded outcomes.
 */
export const solverVersion = 'browser-engineering-1';
export type Adapter = 'packaging_lift_timed_v2' | 'structural_beam' | 'thermal_rod';
export type Inputs = Record<string, number>;
export type Definition = { label: string; adapter: Adapter; inputs: Inputs; change: { field: string; value: number } };
export type Point = { x: number; y: number; measured: number };
export type Result = { points: Point[]; peak: number; at: number; limit: number; unit: string;
  measure: string; verdict: 'Passed' | 'Failed' | 'Inconclusive'; note: string; firstOutside: number | null };
export type Comparison = { reference: Result; changed: Result };
type Field = { key: string; label: string; unit: string; min: number; max: number; integer?: boolean; openMin?: boolean };
const field = (key: string, label: string, unit: string, min: number, max: number, extra: Partial<Field> = {}): Field =>
  ({ key, label, unit, min, max, ...extra });
const length = (key: string, label: string) => field(key, label, 'm', 1e-6, 1e4);
const positive = (key: string, label: string, unit: string, max = 1e12) => field(key, label, unit, 0, max, { openMin: true });
const elements = field('elements', 'Mesh elements', '', 2, 128, { integer: true });
export const adapters = {
  packaging_lift_timed_v2: {
    title: 'Packaging lift', description: 'A force-limited motor raises a secured tray to 150 mm. Check its 10 mm tolerance during the one-second hold.',
    fields: [field('payload_kg', 'Secured tray mass', 'kg', 0, 1), field('head_force_n', 'Downward head force', 'N', 0, 5),
      field('head_onset_ms', 'Press starts', 'ms', 0, 1999, { integer: true }), field('head_duration_ms', 'Press duration', 'ms', 1, 2000, { integer: true })],
    factors: ['head_onset_ms', 'payload_kg', 'head_force_n', 'head_duration_ms']
  },
  structural_beam: {
    title: 'Cantilever beam', description: 'A rectangular beam is clamped at one end. Check its static bending under tip force and distributed load.',
    fields: [length('length_m', 'Span'), length('width_m', 'Width'), length('height_m', 'Bending depth'),
      field('young_modulus_pa', 'Young’s modulus', 'Pa', 1, 1e13), field('tip_force_n', 'Tip force', 'N', -1e12, 1e12),
      field('distributed_load_n_per_m', 'Distributed load', 'N/m', -1e12, 1e12),
      field('face_pressure_pa', 'Uniform face pressure', 'Pa', -1e12, 1e12), positive('max_displacement_m', 'Displacement limit', 'm'), elements],
    factors: ['tip_force_n', 'distributed_load_n_per_m', 'face_pressure_pa']
  },
  thermal_rod: {
    title: 'Thermal rod', description: 'A rod with insulated sides conducts heat along its length. Check the hottest point under a changed boundary condition.',
    fields: [length('length_m', 'Length'), field('area_m2', 'Cross-sectional area', 'm²', 1e-12, 1e6),
      field('conductivity_w_mk', 'Thermal conductivity', 'W/(m·K)', 1e-6, 1e6), positive('left_temperature_k', 'Left-end temperature', 'K', 1e5),
      positive('right_temperature_k', 'Right-end surface temperature', 'K', 1e5), positive('right_ambient_temperature_k', 'Right-end air temperature', 'K', 1e5),
      field('right_film_coefficient_w_m2k', 'End cooling coefficient', 'W/(m²·K)', 0, 1e7),
      field('heat_generation_w_m3', 'Internal heat generation', 'W/m³', 0, 1e12), positive('max_temperature_k', 'Temperature limit', 'K'), elements],
    factors: ['right_ambient_temperature_k', 'right_film_coefficient_w_m2k', 'right_temperature_k', 'left_temperature_k', 'heat_generation_w_m3']
  }
} satisfies Record<Adapter, { title: string; description: string; fields: Field[]; factors: string[] }>;

export function example(adapter: Adapter): Definition {
  const inputs: Inputs = adapter === 'packaging_lift_timed_v2' ? { payload_kg: 0.3, head_force_n: 2.5, head_onset_ms: 500, head_duration_ms: 250 }
    : adapter === 'thermal_rod' ? { length_m: 0.1, area_m2: 0.0004, conductivity_w_mk: 10, left_temperature_k: 310,
        right_ambient_temperature_k: 300, right_film_coefficient_w_m2k: 100, heat_generation_w_m3: 0, max_temperature_k: 315, elements: 16 }
    : { length_m: 0.2, width_m: 0.02, height_m: 0.01, young_modulus_pa: 7e10, tip_force_n: 0,
        distributed_load_n_per_m: 25, face_pressure_pa: 0, max_displacement_m: 0.0001, elements: 16 };
  const change = adapter === 'thermal_rod' ? { field: 'right_ambient_temperature_k', value: 330 }
    : adapter === 'structural_beam' ? { field: 'tip_force_n', value: 5 } : { field: 'head_onset_ms', value: 1000 };
  return { label: adapters[adapter].title, adapter, inputs, change };
}

function validateInputs(adapter: Adapter, raw: unknown): Inputs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Supply an inputs object with numeric SI values.');
  const fields = adapters[adapter].fields;
  const source = raw as Record<string, unknown>;
  for (const key of Object.keys(source)) {
    if (!fields.some(f => f.key === key)) throw new Error('This browser solver does not support input “' + key + '”. Open the full workbench for other model contracts.');
  }
  const defaults: Inputs = adapter === 'structural_beam' ? { tip_force_n: 0, distributed_load_n_per_m: 0, face_pressure_pa: 0, elements: 16 }
    : adapter === 'thermal_rod' ? { heat_generation_w_m3: 0, elements: 16 } : {};
  const values: Inputs = {};
  const prescribed = 'right_temperature_k' in source;
  if (adapter === 'thermal_rod' && prescribed && ('right_ambient_temperature_k' in source || 'right_film_coefficient_w_m2k' in source))
    throw new Error('Choose a prescribed right surface temperature or the ambient temperature and cooling coefficient.');
  for (const f of fields) {
    if (adapter === 'thermal_rod' && (prescribed ? ['right_ambient_temperature_k', 'right_film_coefficient_w_m2k'].includes(f.key) : f.key === 'right_temperature_k')) continue;
    const value = Object.hasOwn(source, f.key) ? source[f.key] : defaults[f.key];
    if (typeof value !== 'number' || !Number.isFinite(value) || (f.openMin ? value <= f.min : value < f.min) || value > f.max || (f.integer && !Number.isInteger(value)))
      throw new Error(f.label + ' requires ' + (f.integer ? 'a whole number' : 'a finite number') + ' ' + (f.openMin ? 'above ' : 'from ') + f.min + ' to ' + f.max + ' ' + f.unit + '.');
    values[f.key] = value;
  }
  if (adapter === 'structural_beam' && values.length_m < 10 * values.height_m) throw new Error('The beam span must be at least ten times its bending depth.');
  if (adapter === 'packaging_lift_timed_v2' && values.head_onset_ms + values.head_duration_ms > 2000) throw new Error('The press must end within the 2000 ms lift cycle.');
  return values;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Supply a prototype JSON object.');
  return value as Record<string, unknown>;
}
export function readDefinition(value: unknown): Definition {
  const file = object(value);
  const item = file.schema === 'failureforge.browser-comparison/v1' ? object(file.definition) : file;
  const key = item.adapter;
  if (typeof key !== 'string' || !Object.hasOwn(adapters, key)) throw new Error('Choose a supported adapter: packaging_lift_timed_v2, structural_beam or thermal_rod.');
  const adapter = key as Adapter, inputs = validateInputs(adapter, item.inputs);
  if (typeof item.label !== 'string' || !item.label.trim() || item.label.trim().length > 120) throw new Error('Name the prototype using 1 to 120 characters.');
  const factor = adapters[adapter].factors.find(k => k in inputs)!;
  const raw = item.change === undefined ? { field: factor, value: inputs[factor] } : object(item.change);
  if (typeof raw.field !== 'string' || !adapters[adapter].factors.includes(raw.field) || !(raw.field in inputs) || typeof raw.value !== 'number')
    throw new Error('Select one supported operating input and supply its changed value.');
  const change = { field: raw.field, value: raw.value };
  validateInputs(adapter, { ...inputs, [change.field]: change.value });
  return { label: item.label.trim(), adapter, inputs, change };
}

function staticResult(points: Point[], peak: number, at: number, limit: number, unit: string, measure: string, note: string, inScope = true): Result {
  const first=points.findIndex(p => p.measured > limit);
  return { points, peak, at, limit, unit, measure, note, verdict: inScope ? (peak <= limit ? 'Passed' : 'Failed') : 'Inconclusive',
    firstOutside: first < 0 ? null : first };
}
function stations(n: number, length: number, value: (fraction: number) => number, magnitude = false): Point[] {
  return Array.from({ length: 2*n + 1 }, (_, i) => {
    const fraction = i / (2*n), y = value(fraction);
    return { x: fraction * length, y, measured: magnitude ? Math.abs(y) : y };
  });
}
function thermal(p: Inputs): Result {
  const heating = p.heat_generation_w_m3 * p.length_m ** 2 / (2 * p.conductivity_w_mk);
  const bi = p.right_film_coefficient_w_m2k * p.length_m / p.conductivity_w_mk;
  const right = p.right_temperature_k ?? (p.left_temperature_k + heating + bi * p.right_ambient_temperature_k) / (1 + bi);
  const delta = right - p.left_temperature_k;
  const temperature = (z: number) => p.left_temperature_k + delta*z + heating*z*(1-z);
  const at = heating ? Math.max(0, Math.min(1, (1 + delta / heating) / 2)) : Number(delta > 0);
  return staticResult(stations(p.elements, p.length_m, temperature), temperature(at), at * p.length_m, p.max_temperature_k, 'K', 'Peak temperature',
    'Exact steady-state conduction with uniform generation. The cursor scans along the rod.');
}
function beam(p: Inputs): Result {
  const rigidity = p.young_modulus_pa * p.width_m * p.height_m ** 3 / 12;
  const force = p.tip_force_n, uniform = (p.distributed_load_n_per_m + p.face_pressure_pa*p.width_m)*p.length_m;
  const displacement = (z: number) => 1000 * (4*force*(3-z) + uniform*(6-4*z+z*z))*z*z*p.length_m**3 / (24*rigidity);
  // Interior zero slopes can govern when the distributed and tip loads oppose each other.
  const a = uniform, b = -3*(uniform+force), c = 3*uniform+6*force;
  const roots: number[] = [];
  if (a === 0 && b !== 0) roots.push(-c/b);
  if (a !== 0 && b*b >= 4*a*c) {
    const q = -0.5*(b + (b >= 0 ? 1 : -1)*Math.sqrt(b*b-4*a*c));
    if (q) roots.push(q/a, c/q);
    else roots.push(-b/(2*a));
  }
  const at = [0, 1, ...roots.filter(x => x > 0 && x < 1)].reduce((best, z) => Math.abs(displacement(z)) > Math.abs(displacement(best)) ? z : best);
  const peak = Math.abs(displacement(at)), inScope = peak <= p.length_m*50;
  return staticResult(stations(p.elements, p.length_m, displacement, true), peak, at*p.length_m, p.max_displacement_m*1000, 'mm', 'Peak deflection',
    inScope ? 'Exact Euler–Bernoulli static line for a clamped rectangular beam. The cursor scans along the span.' : 'Peak deflection exceeds 5% of span. This linear bending model is outside its scope.', inScope);
}

function integrateLift(p: Inputs, subdivisions: number) {
  const dt = 0.001 / subdivisions, mass = 1 + p.payload_kg, points: Point[] = [];
  let z = 0, v = 0, peak = 0, at = 1, topSpeed = 0, maxTravel = 0;
  // Whole-millisecond force edges are step boundaries on both grids. A step
  // ending at an edge integrates the force that acted before that edge.
  for (let i=0; i<=2000*subdivisions; i++) {
    const ms = i / subdivisions, error = Math.abs(0.15-z)*1000;
    topSpeed = Math.max(topSpeed, Math.abs(v));
    maxTravel = Math.max(maxTravel, Math.abs(z));
    if (ms >= 1000 && error > peak) { peak = error; at = ms/1000; }
    if (i % (10*subdivisions) === 0 || ms === p.head_onset_ms || ms === p.head_onset_ms+p.head_duration_ms)
      points.push({ x: ms/1000, y: z*1000, measured: error });
    if (ms === 2000) break;
    const head = ms >= p.head_onset_ms && ms < p.head_onset_ms + p.head_duration_ms ? p.head_force_n : 0;
    const acc = (height: number, velocity: number) => (Math.max(-30, Math.min(30, 9.81+500*(0.15-height)-40*velocity))-head)/mass - 9.81;
    const a1=acc(z,v), v2=v+dt*a1/2, a2=acc(z+dt*v/2,v2), v3=v+dt*a2/2, a3=acc(z+dt*v2/2,v3);
    const v4=v+dt*a3, a4=acc(z+dt*v3,v4);
    z += dt*(v+2*v2+2*v3+v4)/6;
    v += dt*(a1+2*a2+2*a3+a4)/6;
  }
  return { points, peak, at, topSpeed, maxTravel };
}
function lift(p: Inputs): Result {
  const coarse = integrateLift(p, 2), fine = integrateLift(p, 4);
  const error = Math.abs(fine.peak-coarse.peak);
  const resolved = error < 0.001 && Math.abs(fine.peak - 10) > Math.max(0.00001, 2*error) && fine.maxTravel <= 0.5;
  const verdict = resolved ? fine.peak <= 10 && fine.topSpeed <= 2 ? 'Passed' : 'Failed' : 'Inconclusive';
  const first = fine.points.findIndex(point => point.x >= 1 && point.measured > 10);
  return { points: fine.points, peak: fine.peak, at: fine.at, unit: 'mm', limit: 10, measure: 'Peak hold error', verdict,
    firstOutside: first < 0 ? null : first,
    note: 'Force-limited PD controller on a frictionless guide. The hold runs from 1 to 2 s. Peak speed ' + fine.topSpeed.toFixed(3) +
      ' m/s (limit 2 m/s). Two RK4 step sizes differed by ' + error.toPrecision(2) + ' mm at peak hold error.' };
}
export function compare(definition: Definition): Comparison {
  const d = readDefinition(definition);
  if (d.inputs[d.change.field] === d.change.value) throw new Error('Choose a changed value that differs from the reference operating condition.');
  const solve = d.adapter === 'thermal_rod' ? thermal : d.adapter === 'structural_beam' ? beam : lift;
  return { reference: solve(d.inputs), changed: solve({ ...d.inputs, [d.change.field]: d.change.value }) };
}
