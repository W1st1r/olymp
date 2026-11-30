"""Chromium UI contract test. Model capability, preparation, and output are test doubles."""
import argparse
import shutil
from pathlib import Path
from playwright.sync_api import expect, sync_playwright
import browser as staging

MOCK = """
const state = window.modelTest;
export const MODEL_INFO = {name:'WASM test model',bytes:128000000,host:'CPU files'};
export const GPU_MODEL_INFO = {name:'GPU test model',bytes:256000000,host:'GPU files'};
export const canUseModel = () => true;
export const canUseGPUModel = () => Promise.resolve(state.gpu);
export function prepareModel({backend,consent,signal}) {
  if (!consent) throw Error('consent_required');
  state.loads.push(backend);
  if (state.hold) return new Promise((resolve,reject) => {
    signal.addEventListener('abort', () => { state.cancelled++; reject(Error('cancelled')); }, {once:true});
  });
  return Promise.resolve();
}
export function disposeModel() { state.disposed++; }
export async function analyzeSituation({mode,backend,revision}) {
  state.runs.push({mode,backend});
  if(state.fail && mode==='model') throw Object.assign(Error('model_unavailable'),{code:'model_unavailable'});
  return {result:{summary:'Проверка выбора режима.',episodes:[],sanctions:[],questions:[],nextSteps:[]},
    modeUsed:mode,revision,sourceRevision:revision,edition:'Проверка',editionNote:''};
}
"""


def check(browser, url, has_gpu):
    page = browser.new_page()
    page.add_init_script(f"window.modelTest = {{gpu:{str(has_gpu).lower()}, loads:[],runs:[],cancelled:0,disposed:0}};")
    page.route("**/rules-engine.js*", lambda r: r.fulfill(content_type="text/javascript", body=MOCK))
    page.goto(url + "/olymp/rules/", wait_until="domcontentloaded")
    page.locator("#ra-open").click()
    page.locator("#ra-modes summary").click()
    choose = page.locator("#ra-backend")
    download = page.locator("#ra-download")
    info = page.locator("#ra-model-info")
    expect(info).to_contain_text("128 МБ")
    expect(download).to_be_enabled()
    if has_gpu:
        expect(choose).to_be_visible()
        choose.select_option("webgpu")
        expect(info).to_contain_text("GPU test model · загрузка 256 МБ")
        expect(info).to_contain_text("GPU files")
    else:
        expect(choose).to_be_hidden()
    assert not page.evaluate("window.modelTest.loads")
    backend = "webgpu" if has_gpu else "wasm"
    label = "WebGPU" if has_gpu else "WebAssembly"
    page.evaluate("window.modelTest.hold=true")
    download.click()
    expect(download).to_be_disabled()
    page.locator("#ra-stop-download").click()
    expect(download).to_be_enabled()
    assert page.evaluate("window.modelTest.cancelled===1")
    expect(page.locator("#ra-mode")).to_have_text("Быстрый разбор")
    page.evaluate("window.modelTest.hold=false")
    download.click()
    expect(page.locator("#ra-mode")).to_have_text("Локальная модель · " + label)
    page.locator("#ra-message").fill("Какие сведения нужны для жалобы?")
    page.locator("#ra-send").click()
    expect(page.locator("#ra-turn-1 .ra-attribution")).to_contain_text("Локальная модель · " + label)
    assert page.evaluate("window.modelTest.loads") == [backend, backend]
    page.evaluate("window.modelTest.fail=true")
    page.locator("#ra-message").fill("Объясни подробнее")
    page.locator("#ra-send").click()
    expect(page.locator("#ra-choose-model")).to_be_visible()
    expect(page.locator("#ra-retry-lite")).to_be_visible()
    expect(page.locator("#ra-message")).to_have_value("Объясни подробнее")
    page.locator("#ra-retry-lite").click()
    expect(page.locator("#ra-turn-2 .ra-attribution")).to_contain_text("Быстрый разбор")
    assert page.evaluate("window.modelTest.loads") == [backend, backend]
    assert page.evaluate("window.modelTest.runs") == [
        {"mode":"model","backend":backend}, {"mode":"model","backend":backend}, {"mode":"lite","backend":None}]
    page.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site", type=Path, help="override the generated Pages root")
    args = parser.parse_args()
    if args.site:
        staging.ASSETS = args.site
    with staging.pages_server() as url, sync_playwright() as p:
        browser = p.chromium.launch(executable_path=shutil.which("chromium"), args=["--disable-dev-shm-usage"])
        try:
            for available in (True, False):
                check(browser, url, available)
        finally:
            browser.close()
    print("GPU-capable and CPU-only UI contracts passed (simulated engines).")
