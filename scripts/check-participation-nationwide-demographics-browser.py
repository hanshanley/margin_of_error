import argparse
import asyncio
import gzip
import json
from pathlib import Path
from urllib.parse import urlencode
from playwright.async_api import async_playwright

P=DATA=DIMENSIONS=CODES=None

async def check(base,output,widths):
    results=[]
    async with async_playwright() as pw:
        browser=await pw.chromium.launch()
        for width in widths:
            context=await browser.new_context(viewport=dict(width=width,height=950),device_scale_factor=1)
            page=await context.new_page();errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
            url=base+'/voter-participation/?'+urlencode(dict(view='national',year=2026,mode='nationwide_model',dimension='age',**{'demographic-state':'US'}))
            await page.goto(url,wait_until='domcontentloaded')
            try:await page.wait_for_selector('[data-nationwide-code="US"]',timeout=45000)
            except Exception:
                raise AssertionError(dict(url=url,notice=await page.locator('#notice').inner_text(),errors=errors))
            compared=0
            for dimension in DIMENSIONS:
                await page.select_option('#dimension',dimension)
                for code in CODES:
                    await page.select_option('#demographic-state',code)
                    await page.wait_for_function('([code,dimension])=>document.querySelector(`[data-nationwide-code="${code}"][data-dimension="${dimension}"]`)',arg=[code,dimension])
                    actual=await page.locator('[data-nationwide-code]').evaluate_all('(nodes)=>nodes.map(n=>({code:n.dataset.nationwideCode,dimension:n.dataset.dimension,group:n.dataset.group,rate:n.dataset.rate,text:n.innerText}))')
                    expected=[r for r in DATA['estimates'] if r['state_code']==code and r['dimension']==dimension]
                    assert len(actual)==len(expected),(code,dimension,len(actual),len(expected))
                    keyed={r['group_code']:r for r in expected}
                    for row in actual:
                        target=keyed[row['group']]['conditional_voting_pct']
                        assert row['code']==code and row['dimension']==dimension
                        if target is None:assert row['rate']=='' and 'Not available' in row['text']
                        else:assert abs(float(row['rate'])-target)<1e-10
                    compared+=len(actual)
                assert await page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),(width,dimension)
            historical=0
            for dimension,years in [('religion',list(range(2008,2025,2))),('income',[2020,2022,2024]),('age',[2018,2020]),('race',[2018,2020]),('sex',[2018,2020]),('education',[2018,2020])]:
                await page.select_option('#year','2024')
                await page.select_option('#dimension',dimension)
                for year in years:
                    await page.select_option('#year',str(year))
                    for code in CODES:
                        if dimension not in ('religion','income') and code=='US':continue
                        await page.select_option('#demographic-state',code)
                        await page.wait_for_function('([code,dimension,year])=>document.querySelector(`[data-nationwide-code="${code}"][data-dimension="${dimension}"][data-year="${year}"]`)',arg=[code,dimension,year])
                        actual=await page.locator('[data-nationwide-code]').evaluate_all('(nodes)=>nodes.map(n=>({group:n.dataset.group,rate:n.dataset.rate}))')
                        expected=[r for r in DATA['history'] if r['state_code']==code and r['dimension']==dimension and r['year']==year and r['measurement']=='self_reported_voting']
                        assert len(actual)==len(expected),(code,dimension,year)
                        keyed={r['group_code']:r for r in expected}
                        for row in actual:
                            ref=keyed[row['group']];target=ref['native_positive_pct'] if ref['native_positive_pct'] is not None else ref['source_positive_pct']
                            if target is None:assert row['rate']==''
                            else:assert abs(float(row['rate'])-target)<1e-10
                        historical+=len(actual)
            for label,query in [('religion',dict(view='national',year=2026,mode='nationwide_model',dimension='religion',**{'demographic-state':'US'})),
                                ('income',dict(view='national',year=2026,mode='nationwide_model',dimension='income',**{'demographic-state':'AL'})),
                                ('age',dict(view='national',year=2026,mode='nationwide_model',dimension='age',**{'demographic-state':'US'}))]:
                await page.goto(base+'/voter-participation/?'+urlencode(query),wait_until='domcontentloaded')
                await page.wait_for_selector(f'[data-nationwide-code="{query["demographic-state"]}"]')
                await page.locator('#historical-explorer').scroll_into_view_if_needed()
                await page.screenshot(path=str(P/f'{output}-{label}-{width}.png'),full_page=False)
            await page.goto(base+'/voter-participation/?view=national',wait_until='domcontentloaded')
            await page.wait_for_selector('.demographic-grid');assert await page.input_value('#year')=='2024'
            await page.goto(base+'/voter-participation/?view=national&year=2008&dimension=religion&demographic-state=AL',wait_until='domcontentloaded')
            await page.wait_for_selector('[data-nationwide-code="AL"][data-year="2008"]')
            assert await page.input_value('#year')=='2008'
            await page.select_option('#year','2026')
            await page.wait_for_selector('[data-nationwide-code="AL"][data-year="2026"]')
            assert await page.input_value('#mode')=='nationwide_model'
            assert not errors,errors
            results.append(dict(width=width,model_cells=compared,historical_cells=historical,default_2024_preserved=True,source_overrides=False))
            await context.close()
        context=await browser.new_context(java_script_enabled=False,viewport=dict(width=390,height=844))
        page=await context.new_page();await page.goto(base+'/voter-participation/',wait_until='domcontentloaded')
        assert await page.locator('a[href="https://github.com/hanshanley/voter-participation/releases/tag/nationwide-demographic-participation-20261209"]').count()>0
        assert await page.locator('#state-demographic-snapshot tbody tr').count()==102
        await context.close()
        context=await browser.new_context(viewport=dict(width=390,height=844));page=await context.new_page()
        await page.route('**/0aa752eec935fab8421cb95c6f13fd0e3c91b941/**/viewer-data.json.gz',lambda route:route.abort())
        await page.goto(base+'/voter-participation/?view=national&year=2026&mode=nationwide_model',wait_until='domcontentloaded')
        await page.get_by_text('Nationwide evidence could not be verified.',exact=False).wait_for()
        assert await page.locator('[data-nationwide-code]').count()==0
        await context.close();await browser.close()
    receipt=dict(status='pass',base=base,results=results,no_JS_source_access=True,new_source_outage_preserves_missing=True)
    (P/f'{output}.json').write_text(json.dumps(receipt,indent=2)+'\n');print(json.dumps(receipt))

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--base',required=True);parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--expected',type=Path,required=True,help='Complete published viewer-data.json or viewer-data.json.gz')
    parser.add_argument('--widths',default='390,1280');args=parser.parse_args()
    P=args.output.resolve().parent;body=args.expected.read_bytes()
    DATA=json.loads(gzip.decompress(body) if args.expected.suffix=='.gz' else body)
    DIMENSIONS=list(DATA['summary']['dimensions']);CODES=sorted(DATA['summary']['state_names'])
    asyncio.run(check(args.base,args.output.stem,[int(x) for x in args.widths.split(',')]))
