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
