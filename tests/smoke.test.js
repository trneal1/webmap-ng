const assert = require("assert");
const { spawn } = require("child_process");
const path = require("path");
const { chromium } = require("playwright");

const rootArg = process.argv.find(arg=>arg.startsWith("--root="));
const rootDir = path.resolve(__dirname, "..", rootArg ? rootArg.slice("--root=".length) : ".");
const port = Number(process.env.WEBMAP_SMOKE_PORT || 8091);
const baseUrl = `http://127.0.0.1:${port}`;

function startServer(){
    return new Promise((resolve,reject)=>{
        const server = spawn("python3", ["-m", "http.server", String(port), "--bind", "127.0.0.1"], {
            cwd: rootDir,
            stdio: ["ignore", "pipe", "pipe"]
        });

        let stderr = "";
        server.stderr.on("data", chunk=>{ stderr += chunk.toString(); });
        server.on("error", reject);
        server.on("exit", code=>{
            if(code !== null && code !== 0){
                reject(new Error(`Smoke test server exited with ${code}: ${stderr}`));
            }
        });

        const deadline = Date.now() + 5000;
        async function probe(){
            try{
                const response = await fetch(baseUrl + "/webmap.html");
                if(response.ok){
                    resolve(server);
                    return;
                }
            }catch(error){
                // Keep probing until the server is ready.
            }

            if(Date.now() > deadline){
                server.kill();
                reject(new Error("Smoke test server did not start"));
                return;
            }
            setTimeout(probe,100);
        }
        probe();
    });
}

async function waitForApp(page){
    await page.goto(baseUrl + "/webmap.html",{ waitUntil:"domcontentloaded" });
    await page.waitForFunction(()=>
        window.Webmap &&
        window.Webmap.services &&
        window.Webmap.actions &&
        Object.keys(window.Webmap.actions).length > 10
    );
    await page.waitForSelector("#map");
}

async function expectPanelOpen(page,panelSelector){
    await page.waitForFunction(selector=>{
        const panel = document.querySelector(selector);
        return panel && panel.classList.contains("open");
    },panelSelector);
}

async function run(){
    const server = await startServer();
    const browser = await chromium.launch();
    const page = await browser.newPage();
    const consoleErrors = [];
    const pageErrors = [];

    page.on("console", message=>{
        if(message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", error=>pageErrors.push(error.message));

    try{
        await waitForApp(page);

        const namespaceShape = await page.evaluate(()=>({
            hasConfig:Boolean(window.Webmap.config),
            hasState:Boolean(window.Webmap.state),
            hasApi:Boolean(window.Webmap.services.api),
            hasDom:Boolean(window.Webmap.services.dom),
            actionCount:Object.keys(window.Webmap.actions).length
        }));
        assert.strictEqual(namespaceShape.hasConfig,true);
        assert.strictEqual(namespaceShape.hasState,true);
        assert.strictEqual(namespaceShape.hasApi,true);
        assert.strictEqual(namespaceShape.hasDom,true);
        assert(namespaceShape.actionCount > 10,"expected delegated actions to be registered");

        await page.evaluate(()=>toggleShortcutHelpPanel());
        await expectPanelOpen(page,"#shortcutHelpPanel");
        await page.click("#closeShortcutHelp");

        await page.evaluate(()=>togglePriorityPanel());
        await expectPanelOpen(page,"#priorityPanel");
        await page.click("#closePriority");

        await page.evaluate(()=>togglePlotPanel());
        await expectPanelOpen(page,"#plotPanel");
        await page.click("#closePlot");

        await page.evaluate(()=>{
            document.querySelector("#map .leaflet-control-zoom-in").focus();
            window.savedReportData={rawData,countyFeatureByFips,filters,historyMapActive,historyMapCountyAlerts};
            const shared={id:"shared",event:"Wind Advisory",severity:"Severe"};
            const flood={id:"flood",event:"Flood Warning",severity:"Severe"};
            rawData={"01001":[shared,flood,{...flood,id:"another"}],"01003":[shared,{...shared,id:"second"}],
                "02013":[shared],"04001":[{...flood,severity:"Minor"}]};
            countyFeatureByFips={};
            for(const fips of Object.keys(rawData)){
                countyFeatureByFips[fips]={properties:{STATE:fips.slice(0,2)}};
            }
            filters={severity:"Severe"};
            historyMapActive=false;
            historyMapCountyAlerts={"02013":[flood]};
        });
        assert(await page.evaluate(()=>document.activeElement.matches("#map .leaflet-control-zoom-in")));
        const reportRows=()=>page.locator("#stateReport[open] tbody tr").evaluateAll(rows=>
            rows.map(row=>Array.from(row.cells,cell=>cell.textContent)));
        await page.keyboard.press("b");
        assert(await page.locator("#stateReport").isVisible(),"B should open the report from the focused map");
        assert.deepStrictEqual(await reportRows(),[
            ["AK","Wind Advisory","1","1"],["AL","Flood Warning","2","1"],
            ["AL","Wind Advisory","2","2"],["AZ","No matching alerts","0","0"]
        ]);
        await page.keyboard.press("b");
        await page.waitForSelector("#stateReport",{state:"hidden"});
        await page.evaluate(()=>{
            historyMapActive=true;
            openSidebar();
            document.getElementById("closeSidebar").focus();
        });
        await page.keyboard.press("b");
        assert(await page.locator("#stateReport").isVisible(),"lowercase b should work from sidebar buttons");
        assert.deepStrictEqual((await reportRows())[0],["AK","Flood Warning","1","1"]);
        await page.keyboard.press("Escape");
        await page.waitForSelector("#stateReport",{state:"hidden"});
        await page.evaluate(()=>{
            ({rawData,countyFeatureByFips,filters,historyMapActive,historyMapCountyAlerts}=window.savedReportData);
            delete window.savedReportData;
        });

        const countyHistoryLinkScope = await page.evaluate(async()=>{
            const originalReload = reloadCountyHistoryFromControls;
            try{
                reloadCountyHistoryFromControls = async()=>{
                    countyHistoryFrames = [];
                    setCountyHistoryStatus("stubbed");
                };
                showSidebar("01001","Autauga",{
                    properties:{
                        STATE:"01",
                        COUNTY:"001",
                        NAME:"Autauga"
                    }
                });
                const link = document.querySelector("#content .county-history-link");
                return {
                    linkText:link?.textContent || "",
                    clickAction:link?.dataset?.click || "",
                    tooltipHandlerRegistered:Boolean(Webmap.actions["click:openCountyHistoryFromTooltip"]),
                    countyHandlerRegistered:Boolean(Webmap.actions["click:openCountyHistoryFromCountyLink"])
                };
            }finally{
                reloadCountyHistoryFromControls = originalReload;
            }
        });
        assert.deepStrictEqual(countyHistoryLinkScope,{
            linkText:"01001",
            clickAction:"openCountyHistoryFromCountyLink",
            tooltipHandlerRegistered:false,
            countyHandlerRegistered:true
        });

        await page.evaluate(async()=>{
            const originalReload = reloadCountyHistoryFromControls;
            try{
                reloadCountyHistoryFromControls = async()=>{
                    countyHistoryFrames = [];
                    setCountyHistoryStatus("stubbed");
                };
                document.querySelector("#content .county-history-link").click();
                await new Promise(resolve=>setTimeout(resolve,0));
            }finally{
                reloadCountyHistoryFromControls = originalReload;
            }
        });
        await expectPanelOpen(page,"#countyHistoryPanel");
        assert.strictEqual(await page.textContent("#countyHistoryTitle"),"County History: Autauga");
        await page.click("#closeCountyHistory");

        const eventTitleCountScope = await page.evaluate(()=>{
            const originalRawData = Webmap.state.rawData;
            const originalCountyFeatureByFips = Webmap.state.countyFeatureByFips;
            const title = "Test Warning";
            const displayableAlert = {
                id:"urn:oid:displayable",
                event:title,
                headline:"Displayable county alert",
                expires:"2026-07-04T12:00:00Z"
            };
            const hiddenAlert = {
                id:"urn:oid:hidden",
                event:title,
                headline:"Hidden county alert",
                expires:"2026-07-04T12:00:00Z"
            };

            try{
                Webmap.state.rawData = {
                    "01001":[displayableAlert],
                    "99999":[hiddenAlert]
                };
                Webmap.state.countyFeatureByFips = {
                    "01001":{
                        properties:{
                            STATE:"01",
                            NAME:"Autauga"
                        }
                    }
                };

                const panelCount = getEventTitleCounts()
                    .find(([eventTitle])=>eventTitle === title)?.[1]?.alertCount;
                const popupCount = getEventTitleAlertDetails(title).length;
                return { panelCount, popupCount };
            }finally{
                Webmap.state.rawData = originalRawData;
                Webmap.state.countyFeatureByFips = originalCountyFeatureByFips;
            }
        });
        assert.deepStrictEqual(eventTitleCountScope,{ panelCount:1, popupCount:1 });

        const historyPolygonToggleScope = await page.evaluate(()=>{
            const originalHistoryModeActive = Webmap.state.historyModeActive;
            const originalHistoryMapActive = Webmap.state.historyMapActive;
            const originalHistoryAlertFeatures = Webmap.state.historyAlertFeatures;
            const originalLiveAlertFeatures = Webmap.state.liveAlertFeatures;
            const originalAlertPolygonsVisible = Webmap.state.alertPolygonsVisible;
            const originalAlertPolygonLayer = Webmap.state.alertPolygonLayer;
            try{
                if(originalAlertPolygonLayer) map.removeLayer(originalAlertPolygonLayer);
                Webmap.state.alertPolygonLayer = null;
                Webmap.state.historyModeActive = true;
                Webmap.state.historyMapActive = false;
                Webmap.state.alertPolygonsVisible = false;
                Webmap.state.liveAlertFeatures = [];
                Webmap.state.historyAlertFeatures = [{
                    type:"Feature",
                    id:"urn:oid:history-polygon",
                    properties:{
                        event:"Test Warning",
                        headline:"Historical polygon",
                        expires:"2026-07-04T12:00:00Z"
                    },
                    geometry:{
                        type:"Polygon",
                        coordinates:[[[-87,32],[-86.5,32],[-86.5,32.5],[-87,32.5],[-87,32]]]
                    }
                }];

                document.dispatchEvent(new KeyboardEvent("keydown",{
                    key:"v",
                    bubbles:true,
                    cancelable:true
                }));

                let layerCount = 0;
                Webmap.state.alertPolygonLayer?.eachLayer(()=>{ layerCount++; });
                return {
                    visible:Webmap.state.alertPolygonsVisible,
                    hasLayer:Boolean(Webmap.state.alertPolygonLayer),
                    layerCount
                };
            }finally{
                if(Webmap.state.alertPolygonLayer) map.removeLayer(Webmap.state.alertPolygonLayer);
                Webmap.state.alertPolygonLayer = null;
                Webmap.state.historyModeActive = originalHistoryModeActive;
                Webmap.state.historyMapActive = originalHistoryMapActive;
                Webmap.state.historyAlertFeatures = originalHistoryAlertFeatures;
                Webmap.state.liveAlertFeatures = originalLiveAlertFeatures;
                Webmap.state.alertPolygonsVisible = originalAlertPolygonsVisible;
                if(originalAlertPolygonLayer) {
                    Webmap.state.alertPolygonLayer = originalAlertPolygonLayer;
                    originalAlertPolygonLayer.addTo(map);
                }
            }
        });
        assert.deepStrictEqual(historyPolygonToggleScope,{
            visible:true,
            hasLayer:true,
            layerCount:1
        });

        assert.strictEqual(pageErrors.length,0,"page errors: " + pageErrors.join("\n"));
        assert.strictEqual(consoleErrors.length,0,"console errors: " + consoleErrors.join("\n"));
    }finally{
        await browser.close();
        server.kill();
    }
}

run().then(()=>{
    console.log("browser smoke tests passed");
}).catch(error=>{
    console.error(error);
    process.exit(1);
});
