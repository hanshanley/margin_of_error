export const nationwideSource = {
  url: 'https://raw.githubusercontent.com/hanshanley/voter-participation/0aa752eec935fab8421cb95c6f13fd0e3c91b941/data/nationwide-demographic-participation/20261209-01/viewer-data.json.gz',
  sha256: '9f822fdd3e92a6ac0be356a2136124e288dab7293c8f33d346fa7852531b10bd', bytes: 1245651,
  release: 'https://github.com/hanshanley/voter-participation/releases/download/nationwide-demographic-participation-20261209/',
  page: 'https://github.com/hanshanley/voter-participation/releases/tag/nationwide-demographic-participation-20261209',
};
export const nationwideDimensions = [['age', 'Age'], ['race', 'Race / Hispanic ethnicity'], ['sex', 'Sex'],
  ['education', 'Education'], ['religion', 'Religious affiliation'], ['income', 'Family income']];
const codes = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY US'.split(' ');
const dimensions = new Set(nationwideDimensions.map(([key]) => key));
export function validateNationwide(data) {
  const summary = data?.summary;
  if (summary?.contract !== 'participation.nationwide_demographic_participation.v1'
    || summary.jurisdictions !== 52 || summary.includes_DC !== true
    || summary.point_estimates_not_observed_turnout !== true || summary.private_individual_data_used !== false
    || summary.source_population_frame_qualification !== false || summary.new_precinct_population_allocation !== false
    || !Array.isArray(data.history) || !Array.isArray(data.estimates) || data.estimates.length !== summary.conditional_rows)
    throw new Error('Changed nationwide demographic evidence contract');
  const keys = new Set(), totals = new Map(), scopes = new Set();
  for (const row of data.estimates) {
    const key = [row.state_code, row.dimension, row.group_code].join('|');
    if (!codes.includes(row.state_code) || !dimensions.has(row.dimension) || keys.has(key) || row.year !== 2026
      || row.administratively_observed_group_turnout !== false || row.group_population_independently_qualified !== false
      || row.local_allocation !== false || row.individual_history_identified !== false || row.confidence_interval !== null
      || row.frame_correspondence_assumed_not_verified !== true || row.reference_composition_partially_pooled !== true)
      throw new Error('Changed demographic model scope or claim');
    keys.add(key); scopes.add(`${row.state_code}|${row.dimension}`);
    if (row.conditional_voting_pct === null) {
      if (row.reference_citizens !== null || row.modeled_ballots !== null
        || row.disposition !== 'empty_source_reference_not_zero_population') throw new Error('Missing model cell became zero');
      continue;
    }
    const n = row.reference_citizens, b = row.modeled_ballots, p = row.conditional_voting_pct;
    if (![n, b, p, row.sensitivity_min_pct, row.sensitivity_max_pct, row.exact_feasible_min_pct,
      row.exact_feasible_max_pct].every(Number.isFinite) || n <= 0 || b < 0 || b > n || p < 0 || p > 100
      || Math.abs(p - 100*b/n) > 1e-8 || row.exact_feasible_min_pct > p+1e-8
      || row.exact_feasible_max_pct < p-1e-8 || row.sensitivity_min_pct > p+1e-8 || row.sensitivity_max_pct < p-1e-8)
      throw new Error('Changed demographic model denominator, bounds or sensitivity');
    const scope = `${row.state_code}|${row.dimension}`;
    totals.set(scope, (totals.get(scope) || 0) + b);
  }
  if (scopes.size !== 52*6) throw new Error('Incomplete state/DC demographic model coverage');
  for (const [scope, total] of totals) {
    const expected = summary.ballot_benchmarks[scope.split('|')[0]];
    if (!Number.isFinite(expected) || Math.abs(total-expected) > .01) throw new Error('State group model does not retain its benchmark');
  }
  const historicalKeys = new Set();
  for (const row of data.history) {
    const key = [row.state_code, row.dimension, row.group_code, row.year, row.measurement, row.weight].join('|');
    if (!codes.includes(row.state_code) || !(dimensions.has(row.dimension) || row.dimension === 'overall')
      || !Number.isInteger(row.year) || row.year < 2008 || row.year > 2024 || historicalKeys.has(key)
      || !Number.isSafeInteger(row.source_cases) || row.source_cases < 0
      || ![row.total,row.yes,row.no,row.unknown].every(value => Number.isFinite(value) && value >= 0)
      || Math.abs(row.total-row.yes-row.no-row.unknown) > .00001
      || row.total && Math.abs(row.source_positive_pct-100*row.yes/row.total) > 1e-7
      || !row.total && row.source_positive_pct !== null)
      throw new Error('Changed historical source outcome partition');
    historicalKeys.add(key);
  }
  return data;
}
export async function loadNationwide(source = nationwideSource) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(source.url, {signal: controller.signal});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength !== source.bytes || bytes.byteLength > 4000000) throw new Error('Changed nationwide source size');
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x => x.toString(16).padStart(2,'0')).join('');
    if (digest !== source.sha256) throw new Error('Nationwide demographic checksum mismatch');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const reader = stream.getReader(), chunks = []; let size = 0;
    for (;;) {
      const {done,value} = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > 40000000) { await reader.cancel(); throw new Error('Oversized expanded demographic source'); }
      chunks.push(value);
    }
    return validateNationwide(JSON.parse(await new Blob(chunks).text()));
  } finally { clearTimeout(timer); }
}
export function nationwideRows(data, code, dimension, year) {
  return (year === 2026 ? data.estimates : data.history).filter(row => row.state_code === code
    && row.dimension === dimension && (year === 2026 || row.year === year && row.measurement === 'self_reported_voting'))
    .sort((a,b) => dimension === 'religion' || dimension === 'income'
      ? (a.group_code === '.' ? 999 : Number(a.group_code)) - (b.group_code === '.' ? 999 : Number(b.group_code)) : 0);
}

export function renderNationwide(data, {code, dimension, year, group, element, node}) {
  let rows = nationwideRows(data,code,dimension,year);
  if (group && group !== 'All groups') rows = rows.filter(row => row.group_code === group);
  const model = year === 2026;
  const section = node('section', 'civic-group-comparison');
  section.append(node('p','group-reading',model
    ? 'Percentage within each assumed group who vote in this scenario—not the group’s share of voters, party choice, switching or measured staying home.'
    : 'Percentage of each survey group’s full source weight reporting voting. Nonresponse stays in the denominator; these are not administrative turnout counts.'));
  if (model) section.append(node('p','group-validation-warning',
    'Frozen December 9 research scenario, not live measured turnout. Uses 2024 reference composition, 2022 reported-voting patterns and the retained UF ballot benchmark. Religion and income population shares are especially assumption-dependent.'));
  else if (['religion','income'].includes(dimension)) section.append(node('p','group-validation-warning',
    'CES national survey weights are not independently qualified state population weights. Small samples and missing voting answers can materially change these descriptive percentages.'));
  if (model && dimension==='religion' && code==='US') section.append(node('p','group-reading',
    'Current-voter composition gives materially different scenarios for some faiths. The U.S.-excluding-D.C. checks below compare both approaches; that alternative is not included in the historical-model assumption ranges.'));
  const table = node('table','civic-group-table'), head = node('thead'), tr = node('tr'), body = node('tbody');
  for (const label of ['Group',model ? 'Conditional voting' : 'Reported voting']) {
    const cell = node('th','',label); cell.scope='col';tr.append(cell);
  }
  head.append(tr);table.append(head);
  for (const row of rows) {
    const line=node('tr','civic-group-row'), name=node('th','',row.group), value=node('td','civic-group-estimate');name.scope='row';
    const percent = model ? row.conditional_voting_pct : row.native_positive_pct ?? row.source_positive_pct;
    Object.assign(line.dataset,{nationwideCode:code,dimension,group:row.group_code,year:String(year),rate:percent ?? ''});
    value.append(node('strong','civic-group-value',percent === null ? 'Not available' : `${percent.toFixed(1)}%`));
    const n=model ? row.reference_source_cases : row.source_cases;
    const support=node('p','group-source-support',model && percent === null
      ? 'No national reference source; no population zero or estimate is inferred.'
      : model && row.source_reference_sample_zero
        ? 'No local reference cases; modeled borrowing, not recovered observations.'
      : `${n.toLocaleString('en-US')} ${model ? 'reference' : 'source'} respondents${!row[model ? 'source_description_supported' : 'source_support_screen'] ? ' · limited source support' : ''}.`);
    name.append(support);
    if (model && percent !== null) {
      value.append(node('p','group-source-support',`Assumption range ${row.sensitivity_min_pct.toFixed(1)}–${row.sensitivity_max_pct.toFixed(1)}%`));
      const alternative=dimension==='religion' && code==='US' && data.current_religion_checks.find(
        comparison=>comparison.group_codes.length===1 && comparison.group_codes[0]===row.group_code);
      if (alternative) value.append(node('p','group-source-support',
        `U.S. excluding D.C.: historical ${alternative.prior_model_conditional_voting_pct.toFixed(1)}%; current-composition ${alternative.current_composition_implied_voting_pct === null ? 'infeasible' : alternative.current_composition_implied_voting_pct.toFixed(1)+'%'}.`));
    } else if (!model && row.unknown_pct !== null) value.append(node('p','group-source-support',`${row.unknown_pct.toFixed(1)}% voting response unknown`));
    line.append(name,value);body.append(line);
  }
  table.append(body);section.append(table);
  if (!rows.length) section.append(node('p','empty','No matching source selected for this group/year. Missing is not zero.'));
  if (model) {
    const details=node('details'), summary=node('summary','','How to read the range and denominator');
    details.append(summary,node('p','','The range varies reference/prior year, unknown-response assignment, pooling strength, historical contrast and ballot total. It is not a confidence interval. Feasible accounting bounds and every scenario are in the full query download. Matching statewide ballots does not independently validate any group rate. No state estimate is allocated to counties or precincts.'));
    section.append(details);
    if (dimension==='religion' && code==='US') {
      const compare=node('details');compare.append(node('summary','','Compare current-voter religion evidence'));
      compare.append(node('p','','A separate 2026 current-voter-composition scenario gives different answers. It excludes D.C. from both numerator and reference and assumes compatible religious categories and populations; neither method independently measures group turnout.'));
      for (const row of data.current_religion_checks) compare.append(node('p','',
        `${row.group}: historical-prior scenario ${row.prior_model_conditional_voting_pct.toFixed(1)}%; current-composition scenario ${row.current_composition_implied_voting_pct === null ? 'infeasible' : row.current_composition_implied_voting_pct.toFixed(1)+'%'}.`));
      section.append(compare);
    }
  }
  const downloads=node('p'), link=node('a','source-link','Full data, every query and methods on GitHub');
  link.href=nationwideSource.page;downloads.append(link);
  section.append(downloads);element.replaceChildren(section);return rows;
}
