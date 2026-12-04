"""Check both recording-card navigation paths on the disposable smoke stack."""
import sys
from pathlib import Path
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait

base, cookies = sys.argv[1:]
options = webdriver.ChromeOptions()
for flag in ["--headless=new", "--ignore-certificate-errors", "--no-sandbox", "--window-size=1280,900"]:
    options.add_argument(flag)
with webdriver.Chrome(options=options) as browser:
    browser.get(base + "/login")
    browser.set_window_size(390, 844)
    assert not browser.find_elements(By.CSS_SELECTOR, "input[type=password], a[href='/admin']")
    assert browser.execute_script("return document.documentElement.scrollWidth <= innerWidth")
    browser.find_element(By.ID, "portal-theme").click()
    browser.get(base + "/admin")
    WebDriverWait(browser, 10).until(lambda d: d.find_element(By.CSS_SELECTOR, "form[action='/admin'] input[type=password]").is_displayed())
    browser.execute_cdp_cmd("Emulation.setEmulatedMedia", {"features": [{"name": "prefers-reduced-motion", "value": "reduce"}]})
    assert browser.execute_script("return getComputedStyle(document.querySelector('.login-layout')).animationName") == "none"
    browser.set_window_size(1280, 900)
    for line in Path(cookies).read_text().splitlines():
        fields = line.split("\t")
        if len(fields) == 7:
            browser.add_cookie({"name": fields[5], "value": fields[6], "path": "/"})
    for label, expanded in [("Протокол", True), ("Смотреть", False)]:
        browser.get(base + "/my-recordings?q=CI%20minutes")
        browser.find_element(By.LINK_TEXT, label).click()
        WebDriverWait(browser, 10).until(lambda d: d.find_element(By.ID, "minutes-tools").is_displayed())
        grid = browser.find_element(By.ID, "meeting-grid")
        assert ("minutes-expanded" in grid.get_attribute("class").split()) == expanded
        if expanded:
            assert browser.find_element(By.ID, "minutes-formatted").is_displayed()
            browser.find_element(By.ID, "minutes-close").click()
            assert "minutes-expanded" not in grid.get_attribute("class").split()

    browser.get(base + "/operations/performance")
    for width in [1440, 900, 390]:
        browser.set_window_size(width, 900)
        assert browser.execute_script("""
            const box = selector => document.querySelector(selector).getBoundingClientRect()
            return document.documentElement.scrollWidth <= innerWidth &&
                box('.speed-panel').top - box('.perf-grid').bottom >= 16 &&
                box('.speed-panel + .panel').top - box('.speed-panel').bottom >= 16
        """), width
