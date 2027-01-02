"""Exercise the offline pages with Python Playwright and a local Chromium."""

import io
import shutil
import zipfile

import numpy as np
from playwright.sync_api import sync_playwright
from scipy.io import wavfile

from audio import LIFT_MS, OUT, RATE, TAKES


def samples(path, rate=RATE):
    sr, x = wavfile.read(path)
    assert sr == rate and x.ndim == 1 and x.dtype == np.int16
    assert 0 < np.max(np.abs(x.astype(float))) < 32767
    return x.astype(float)


def mix(press, lift, rate=RATE):
    offset = rate * LIFT_MS // 1000
    result = np.zeros(max(len(press), offset + len(lift)))
    result[: len(press)] += press
    result[offset : offset + len(lift)] += lift
    return result


def check_masters(names):
    for name in names:
        for n in range(1, TAKES + 1):

            def read(part):
                return samples(OUT / "masters" / f"{name}-{part}-{n}.wav", 48000)

            # The two layers are quantized independently of the full mix.
            expected = mix(read("place"), read("bend"), 48000)
            np.testing.assert_allclose(read("capture"), expected, atol=1)


def check_export(page, study, name):
    with page.expect_download() as download:
        page.click("#download")
    press = samples(OUT / study / f"{name}-place-1.wav")
    lift = samples(OUT / study / f"{name}-bend-1.wav")
    with zipfile.ZipFile(download.value.path()) as archive:
        assert archive.testzip() is None

        def read(key):
            return samples(io.BytesIO(archive.read(key)))

        np.testing.assert_array_equal(read(f"{name}-place.wav"), press)
        np.testing.assert_allclose(read(f"{name}-{name}-capture.wav"), mix(press, lift), atol=1)


def check_page(browser, study, mobile):
    width = 390 if mobile else 1240
    page = browser.new_page(
        viewport={"width": width, "height": 850}, has_touch=mobile, offline=True
    )
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda e: errors.append(e))
    page.set_content((OUT / f"{study.capitalize()}.html").read_text())
    assert not errors, errors
    assert page.evaluate("document.documentElement.scrollWidth") <= width
    # Log scheduling without changing playback or the offline WAV export.
    page.evaluate("""()=>{
        window.plays=[]
        const start=AudioBufferSourceNode.prototype.start
        AudioBufferSourceNode.prototype.start=function(t,offset=0){
          if(this.context instanceof AudioContext) plays.push([t,offset,this.playbackRate.value])
          start.call(this,t,offset)
        }
    }""")

    def plays():
        return page.evaluate("plays.splice(0)")

    stamp = study == "stamp"
    assert page.is_visible("#press") == stamp and page.is_visible("#lock") != stamp
    names = page.locator("#release option").evaluate_all("items=>items.slice(1).map(o=>o.value)")
    assert (
        {"stamp", "seal", "office", "document"} <= set(names)
        if stamp
        else {"slate", "beach", "sumi", "riso", "phosphor", "wood", "night"} <= set(names)
    )
    if mobile:
        page.select_option("#mobile", "2")
        assert len(plays()) == 3
        if stamp:
            page.tap("#press")
            assert plays()[1][1] > 0.2
        page.tap("#capture")
        assert "2 removed" in page.inner_text("#boardinfo")
        page.tap("#blank")
        page.tap("#board")
        assert "Black placed" in page.inner_text("#boardinfo")
    else:
        if stamp:
            check_masters(names)
            for name in ["office", "rubber", "document"]:
                page.click(f'[data-play="{name}"]')
                assert len(plays()) == 1
            page.locator("#press").hover()
            page.mouse.down()
            assert len(plays()) == 1
            page.mouse.up()
            assert plays()[0][1] > 0.2
        else:
            page.check("#lock")
        look = page.inner_text("#look")
        for i, name in enumerate(names):
            page.keyboard.press(str(i + 1))
            sounds = plays()
            assert len(sounds) == 3
            assert abs(sounds[2][0] - sounds[1][0] - LIFT_MS / 1000) < 0.0001
            assert page.inner_text("#look") == look
            check_export(page, study, name)
        if not stamp:
            page.uncheck("#lock")
            assert page.inner_text("#look") == "Night"
        page.select_option("#release", names[1])
        page.check("#size")
        plays()
        page.click("#capture")
        assert abs(plays()[1][2] - 0.995) < 0.0001
        page.click("#moves")
        page.wait_for_function("()=>plays.length>=11")
        assert len(plays()) == 11
    assert not errors, errors
    page.close()
    print(study, width, "OK")


if __name__ == "__main__":
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=shutil.which("chromium"))
        for study in ["stamp", "palettes"]:
            for mobile in (True, False):
                check_page(browser, study, mobile)
        browser.close()
