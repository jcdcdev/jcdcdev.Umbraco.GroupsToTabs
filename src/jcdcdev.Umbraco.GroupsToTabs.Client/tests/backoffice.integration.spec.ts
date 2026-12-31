import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

const adminEmail = "admin@example.com";
const adminPassword = "1234567890";
const dashboardUrl = "/umbraco/section/settings/dashboard/groups-to-tabs";
const documentTypeKey = "c1a2b3c4-d5e6-4f70-8a9b-0c1d2e3f4a5b";
const documentTypeUrl = `/umbraco/section/settings/workspace/document-type/edit/${documentTypeKey}`;
const screenshotsDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
    "test-results",
    "screenshots"
);

const expectedPropertyNames = [
    "First Text",
    "First Number",
    "Second Textarea",
    "Second Toggle",
    "Third Text"
];
const expectedGroupNames = ["First Group", "Second Group", "Third Group"];

async function capturePageScreenshot(page: Page, testInfo: TestInfo, name: string) {
    await mkdir(screenshotsDir, { recursive: true });
    const filePath = path.join(screenshotsDir, `${name}.png`);
    await page.screenshot({ path: filePath, fullPage: true });
    await testInfo.attach(name, { path: filePath, contentType: "image/png" });
}

async function captureElementScreenshot(locator: Locator, testInfo: TestInfo, name: string) {
    await mkdir(screenshotsDir, { recursive: true });
    const filePath = path.join(screenshotsDir, `${name}.png`);
    await locator.screenshot({ path: filePath });
    await testInfo.attach(name, { path: filePath, contentType: "image/png" });
}

async function login(page: Page) {
    await page.goto("/umbraco");
    await expect(page.locator('input[name="username"]')).toBeVisible();
    await page.locator('input[name="username"]').fill(adminEmail);
    await page.locator('input[name="password"]').fill(adminPassword);
    await page.getByRole("button", { name: "Login" }).click();
    await expect(page).toHaveURL(/\/umbraco\/section\/content/);
}

async function inputValues(page: Page, selector: string) {
    return await page.locator(selector).evaluateAll(elements =>
        elements.map(element => (element as HTMLInputElement).value)
    );
}

async function getListedNames(page: Page, rootUrl: string, expectedText: string, menuHrefPart: string) {
    await page.goto(rootUrl);
    const menuItem = page.locator("uui-menu-item").filter({ hasText: expectedText });
    const listLink = page.locator(`a[href*="${menuHrefPart}"]`).filter({ hasText: expectedText });
    await expect(menuItem.or(listLink).first()).toBeVisible();

    const menuNames = await page.locator("uui-menu-item").evaluateAll((elements, hrefPart) =>
        elements
            .map(element => ({
                text: element.innerText.trim(),
                href: element.getAttribute("href")
            }))
            .filter(item => item.href?.includes(hrefPart))
            .map(item => item.text),
        menuHrefPart
    );
    if (menuNames.length > 0) {
        return menuNames;
    }

    return await page.locator(`a[href*="${menuHrefPart}"]`).evaluateAll(elements =>
        elements.map(element => element.innerText.trim()).filter(text => text.length > 0)
    );
}

async function getDocumentTypeNames(page: Page) {
    return await getListedNames(
        page,
        "/umbraco/section/settings/workspace/document-type-root",
        "Groups To Tabs Test",
        "document-type/edit/"
    );
}

async function getDataTypeNames(page: Page) {
    return await getListedNames(
        page,
        "/umbraco/section/settings/workspace/data-type-root",
        "Textstring",
        "data-type/edit/"
    );
}

test.describe.configure({ mode: "serial" });

test("dashboard shows available conversion types and cancel leaves groups unchanged", async ({ page }, testInfo) => {
    await login(page);

    await page.goto(dashboardUrl);
    const dashboard = page.locator("groups-to-tabs-dashboard");
    await expect(dashboard).toBeVisible();

    const contentTypesButton = dashboard.locator("uui-button").filter({ hasText: "Content Types" });
    const mediaTypesButton = dashboard.locator("uui-button").filter({ hasText: "Media Types" });
    const memberTypesButton = dashboard.locator("uui-button").filter({ hasText: "Member Types" });
    const submitButton = dashboard.locator('uui-button[label="Submit"]');

    await expect(contentTypesButton).toBeVisible();
    await expect(mediaTypesButton).toBeVisible();
    await expect(memberTypesButton).toBeVisible();
    await expect(submitButton).toHaveAttribute("disabled", "");

    await contentTypesButton.click();
    await expect(contentTypesButton).toHaveAttribute("look", "primary");
    await expect(submitButton).not.toHaveAttribute("disabled", "");
    await captureElementScreenshot(dashboard, testInfo, "dashboard-content-types-selected");

    await submitButton.click();
    const confirmButton = page.locator('uui-modal-dialog uui-button[label="Confirm"]');
    const cancelButton = page.locator('uui-modal-dialog uui-button[label="Cancel"]');
    await expect(confirmButton).toBeVisible();
    await expect(cancelButton).toBeVisible();
    await capturePageScreenshot(page, testInfo, "dashboard-confirmation");

    await cancelButton.click();
    await expect(confirmButton).toBeHidden();

    await page.goto(documentTypeUrl);
    await expect.poll(() => inputValues(page, 'input[placeholder="Enter a name..."]')).toEqual(expectedGroupNames);
    await expect.poll(() => inputValues(page, 'input[placeholder="Label..."]')).toEqual(expectedPropertyNames);
    await expect(page.locator("uui-tab").filter({ hasText: "First Group" })).toHaveCount(0);
    await capturePageScreenshot(page, testInfo, "document-type-groups-before");
});

test("converting content types moves groups to tabs and preserves document type, data type and property ordering", async ({ page }, testInfo) => {
    await login(page);

    const documentTypesBefore = await getDocumentTypeNames(page);
    const dataTypesBefore = await getDataTypeNames(page);
    expect(documentTypesBefore).toEqual(expect.arrayContaining(["Base Page", "Groups To Tabs Test", "Home"]));
    expect(dataTypesBefore).toEqual(expect.arrayContaining(["Numeric", "Textarea", "Textstring", "True/false"]));

    await page.goto(documentTypeUrl);
    await expect.poll(() => inputValues(page, 'input[placeholder="Enter a name..."]')).toEqual(expectedGroupNames);
    await expect.poll(() => inputValues(page, 'input[placeholder="Label..."]')).toEqual(expectedPropertyNames);

    await page.goto(dashboardUrl);
    const dashboard = page.locator("groups-to-tabs-dashboard");
    await expect(dashboard).toBeVisible();
    await dashboard.locator("uui-button").filter({ hasText: "Content Types" }).click();
    await dashboard.locator('uui-button[label="Submit"]').click();
    await page.locator('uui-modal-dialog uui-button[label="Confirm"]').click();

    const successToast = page.locator('uui-toast-notification[color="positive"]')
        .filter({ hasText: /Moved [1-9]\d* Property Groups across \d+ types/ });
    await expect(successToast).toBeVisible();
    await capturePageScreenshot(page, testInfo, "dashboard-success");

    await page.goto(documentTypeUrl);
    const firstTab = page.locator("uui-tab").filter({ hasText: "First Group" });
    await expect(firstTab).toBeVisible();
    await expect(page.locator("uui-tab").filter({ hasText: "Second Group" })).toBeVisible();
    await expect(page.locator("uui-tab").filter({ hasText: "Third Group" })).toBeVisible();
    await firstTab.click();
    await expect.poll(() => inputValues(page, 'input[placeholder="Unnamed"]')).toEqual(["First Group"]);
    await expect.poll(() => inputValues(page, 'input[placeholder="Label..."]')).toEqual(["First Text", "First Number"]);
    await expect(page.locator('uui-button[label="Editor settings"]')).toHaveText(["Textstring", "Numeric"]);
    await capturePageScreenshot(page, testInfo, "document-type-tabs-first-group");

    await page.locator("uui-tab").filter({ hasText: "Second Group" }).click();
    await expect(page.locator("uui-tab").filter({ hasText: "First Group" })).toBeVisible();
    await expect.poll(() => inputValues(page, 'input[placeholder="Unnamed"]')).toEqual(["Second Group"]);
    await expect.poll(() => inputValues(page, 'input[placeholder="Label..."]')).toEqual(["Second Textarea", "Second Toggle"]);
    await expect(page.locator('uui-button[label="Editor settings"]')).toHaveText(["Textarea", "True/false"]);
    await capturePageScreenshot(page, testInfo, "document-type-tabs-second-group");

    await page.locator("uui-tab").filter({ hasText: "Third Group" }).click();
    await expect.poll(() => inputValues(page, 'input[placeholder="Unnamed"]')).toEqual(["Third Group"]);
    await expect.poll(() => inputValues(page, 'input[placeholder="Label..."]')).toEqual(["Third Text"]);
    await expect(page.locator('uui-button[label="Editor settings"]')).toHaveText(["Textstring"]);

    const documentTypesAfter = await getDocumentTypeNames(page);
    const dataTypesAfter = await getDataTypeNames(page);
    expect(documentTypesAfter).toEqual(documentTypesBefore);
    expect(dataTypesAfter).toEqual(dataTypesBefore);

    const documentTypeResponse = await page.evaluate(async key => {
        const tokenResponse = localStorage.getItem("umb:userAuthTokenResponse");
        const token = tokenResponse ? JSON.parse(tokenResponse).access_token : undefined;
        const response = await fetch(`/umbraco/management/api/v1/document-type/${key}`, {
            credentials: "include",
            headers: { Authorization: `Bearer ${token ?? "[redacted]"}` }
        });
        const text = await response.text();
        return { status: response.status, body: text ? JSON.parse(text) : null };
    }, documentTypeKey);
    expect(documentTypeResponse.status).toBe(200);

    const containers = documentTypeResponse.body.containers
        .map((container: { id: string; name: string; type: string; sortOrder: number }) => ({
            id: container.id,
            name: container.name,
            type: container.type,
            sortOrder: container.sortOrder
        }))
        .sort((a: { sortOrder: number }, b: { sortOrder: number }) => a.sortOrder - b.sortOrder);
    expect(containers).toEqual([
        { id: "a1111111-1111-4111-8111-111111111111", name: "First Group", type: "Tab", sortOrder: 0 },
        { id: "a2222222-2222-4222-8222-222222222222", name: "Second Group", type: "Tab", sortOrder: 1 },
        { id: "a3333333-3333-4333-8333-333333333333", name: "Third Group", type: "Tab", sortOrder: 2 }
    ]);

    const containerNames = new Map(containers.map(container => [container.id, container.name]));
    const properties = documentTypeResponse.body.properties
        .map((property: {
            name: string;
            sortOrder: number;
            container: { id: string };
            dataType: { id: string };
        }) => ({
            name: property.name,
            sortOrder: property.sortOrder,
            group: containerNames.get(property.container.id),
            dataTypeId: property.dataType.id
        }))
        .sort((a: { sortOrder: number }, b: { sortOrder: number }) => a.sortOrder - b.sortOrder);
    expect(properties).toEqual([
        { name: "First Text", sortOrder: 0, group: "First Group", dataTypeId: "0cc0eba1-9960-42c9-bf9b-60e150b429ae" },
        { name: "First Number", sortOrder: 1, group: "First Group", dataTypeId: "2e6d3631-066e-44b8-aec4-96f09099b2b5" },
        { name: "Second Textarea", sortOrder: 2, group: "Second Group", dataTypeId: "c6bac0dd-4ab9-45b1-8e30-e4b619ee5da3" },
        { name: "Second Toggle", sortOrder: 3, group: "Second Group", dataTypeId: "92897bc6-a5f3-4ffe-ae27-f2e7e33dda49" },
        { name: "Third Text", sortOrder: 4, group: "Third Group", dataTypeId: "0cc0eba1-9960-42c9-bf9b-60e150b429ae" }
    ]);
});
