import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateNationwide, nationwideRows, nationwideDimensions } from '../public/scripts/participation-nationwide-demographics.js';

const codes='AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY US'.split(' ');
function fixture() {
  const estimates=codes.flatMap(state_code => nationwideDimensions.map(([dimension]) => ({state_code,dimension,
    group_code:'1',group:'Example',year:2026,administratively_observed_group_turnout:false,
    group_population_independently_qualified:false,local_allocation:false,individual_history_identified:false,
    confidence_interval:null,frame_correspondence_assumed_not_verified:true,reference_composition_partially_pooled:true,
    reference_citizens:state_code==='US' ? 510 : 10, modeled_ballots:state_code==='US' ? 102 : 2,
    conditional_voting_pct:20,sensitivity_min_pct:10,sensitivity_max_pct:30,exact_feasible_min_pct:20,exact_feasible_max_pct:20})));
  return {summary:{contract:'participation.nationwide_demographic_participation.v1',jurisdictions:52,includes_DC:true,
    point_estimates_not_observed_turnout:true,private_individual_data_used:false,source_population_frame_qualification:false,
    new_precinct_population_allocation:false,conditional_rows:estimates.length,
    ballot_benchmarks:Object.fromEntries(codes.map(code => [code,code==='US' ? 102 : 2]))},estimates,history:[]};
}
test('requires every state/DC for each dimension',()=> {
  const data=fixture();assert.equal(validateNationwide(data),data);
  data.estimates.pop();data.summary.conditional_rows--;
  assert.throws(()=>validateNationwide(data),/Incomplete state/);
});
test('refuses measured-turnout promotion and incompatible denominator',()=> {
  const data=fixture();data.estimates[0].administratively_observed_group_turnout=true;
  assert.throws(()=>validateNationwide(data),/scope or claim/);
  data.estimates[0].administratively_observed_group_turnout=false;data.estimates[0].conditional_voting_pct=30;
  assert.throws(()=>validateNationwide(data),/denominator/);
});
test('refuses missing-as-zero and state-total mismatch',()=> {
  const data=fixture();data.estimates[0].conditional_voting_pct=null;
  assert.throws(()=>validateNationwide(data),/became zero/);
  const other=fixture();other.summary.ballot_benchmarks.AL=3;
  assert.throws(()=>validateNationwide(other),/benchmark/);
});
test('selects full country, D.C. and native numeric category order',()=> {
  const data=fixture();assert.equal(nationwideRows(data,'DC','religion',2026).length,1);
  const base=data.estimates.find(r=>r.state_code==='US' && r.dimension==='religion');
  data.estimates=[...['10','.','2','1'].map(group_code=>({...base,group_code}))];
  assert.deepEqual(nationwideRows(data,'US','religion',2026).map(r=>r.group_code),['1','2','10','.']);
});
test('historical selectors never substitute record absence for self-reported no',()=> {
  const data=fixture();data.history=[{state_code:'US',dimension:'religion',year:2022,group_code:'1',measurement:'self_reported_voting'},
    {state_code:'US',dimension:'religion',year:2022,group_code:'1',measurement:'record_positive_not_confirmed_nonvote'}];
  assert.equal(nationwideRows(data,'US','religion',2022).length,1);
  assert.equal(nationwideRows(data,'US','religion',2022)[0].measurement,'self_reported_voting');
});
