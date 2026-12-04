import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compare, example, readDefinition } from './BrowserWorkbenchPhysics.ts';

function near(actual, expected, atol=1e-8) { assert.ok(Math.abs(actual-expected) <= atol, actual+' vs '+expected); }

test('fresh lift reproduces CPU simulation peaks and the recorded tolerance crossing',()=>{
  const fixture=JSON.parse(readFileSync(new URL('../../../output/verification/lift-hold-replay.json',import.meta.url),'utf8'));
  const d=example('packaging_lift_timed_v2'), result=compare(d);
  [result.reference,result.changed].forEach((r,i)=>{
    const expected=fixture.runs[i];
    near(r.peak,expected.solver_peak_error_mm,0.0001);
    assert.equal(r.verdict,expected.passed?'Passed':'Failed');
    if(expected.first_above) near(r.points[r.firstOutside].x,expected.first_above.time_s);
  });
  d.change={field:'head_force_n',value:0};
  assert.ok(compare(d).changed.peak<6);
});
test('fresh thermal pair uses the continuous maximum and a common 315 K limit',()=>{
  const d=example('thermal_rod'), pair=compare(d);
  assert.equal(pair.reference.peak,310); assert.equal(pair.changed.peak,320);
  near(pair.changed.points[pair.changed.firstOutside].x,0.053125);
  near(pair.changed.points[pair.changed.firstOutside].measured,315.3125);
  d.inputs.right_film_coefficient_w_m2k=0;
  assert.deepEqual(compare(d).reference,compare(d).changed);
});
test('supports prescribed end temperatures and interior thermal peaks between saved stations',()=>{
  const d=example('thermal_rod');
  delete d.inputs.right_ambient_temperature_k; delete d.inputs.right_film_coefficient_w_m2k;
  Object.assign(d.inputs,{elements:2,right_temperature_k:311,heat_generation_w_m3:50000});
  d.change={field:'right_temperature_k',value:318};
  const {reference}=compare(d);
  assert.ok(reference.peak>Math.max(...reference.points.map(p=>p.y))); assert.ok(reference.at>0 && reference.at<d.inputs.length_m);
});
test('beam obeys analytic tip load response, handles cancelling forces and flags large deflection',()=>{
  const d=example('structural_beam');
  d.inputs.distributed_load_n_per_m=0;
  const {changed}=compare(d), p=d.inputs;
  near(changed.peak,1000*d.change.value*p.length_m**3/(3*p.young_modulus_pa*p.width_m*p.height_m**3/12));
  d.inputs.distributed_load_n_per_m=25;
  d.change.value=-3*d.inputs.distributed_load_n_per_m*p.length_m/8;
  const opposite=compare(d).changed;
  near(opposite.points.at(-1).y,0); assert.ok(opposite.at>0 && opposite.at<p.length_m); assert.ok(opposite.peak>0);
  d.change.value=1e7; assert.equal(compare(d).changed.verdict,'Inconclusive');
});
test('regular prototype templates import with explicit units and export evidence always recomputes',()=>{
  const raw=JSON.parse(readFileSync(new URL('../public/examples/beam-reference.json',import.meta.url),'utf8'));
  const draft=readDefinition(raw);
  assert.throws(()=>compare(draft),/differs/);
  draft.change={field:'tip_force_n',value:3};
  const reloaded=readDefinition({schema:'failureforge.browser-comparison/v1',definition:draft,comparison:{changed:{verdict:'Invented'}}});
  assert.deepEqual(compare(reloaded),compare(draft));
});
test('unsupported physics, invalid input numbers and incompatible operating conditions are rejected',()=>{
  const thermal=example('thermal_rod'), lift=example('packaging_lift_timed_v2'), beam=example('structural_beam');
  assert.throws(()=>readDefinition({...thermal,inputs:{...thermal.inputs,right_temperature_k:295}}),/Choose a prescribed/);
  assert.throws(()=>compare({...lift,change:{field:'head_onset_ms',value:1985}}),/2000 ms/);
  assert.throws(()=>compare({...beam,inputs:{...beam.inputs,height_m:0.1}}),/ten times/);
  assert.throws(()=>compare({...thermal,change:{field:'right_ambient_temperature_k',value:Infinity}}),/finite/);
  assert.throws(()=>readDefinition({...beam,inputs:{...beam.inputs,span_loads:[]}}),/span_loads/);
  assert.throws(()=>readDefinition({...beam,adapter:'__proto__'}),/supported adapter/);
});
