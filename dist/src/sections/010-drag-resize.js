// ===== DRAG RESIZE =====
const resizer = Webmap.services.dom.byId('resizer');
const resizeSidebar = Webmap.services.dom.byId('sidebar');
const resizeMapElement = Webmap.services.dom.byId('map');
let isResizing = false;

Webmap.services.dom.listen(resizer,'mousedown',() => { isResizing = true; });

Webmap.services.dom.listenDocument('mousemove',(e) => {
    if (!isResizing) return;

    const totalWidth = window.innerWidth;
    const sidebarWidth = totalWidth - e.clientX;

    const min = 200;
    const max = totalWidth * 0.6;

    if (sidebarWidth < min || sidebarWidth > max) return;

    resizeSidebar.style.width = sidebarWidth + 'px';
    resizeMapElement.style.width = (totalWidth - sidebarWidth - 6) + 'px';

    // NEW: fix map rendering while resizing
    map.invalidateSize();
});

Webmap.services.dom.listenDocument('mouseup',() => { isResizing = false; });

const restoreReportWindow = (() => {
    const dialog = document.getElementById("stateReport");
    const layouts = new Map();
    function place({left, top, width, height}) {
        width = Math.min(innerWidth, Math.max(320, width));
        height = Math.min(innerHeight, Math.max(dialog.dataset.key === "b" ? 260 : 150, height));
        left = Math.max(0, Math.min(innerWidth - width, left));
        top = Math.max(0, Math.min(innerHeight - height, top));
        dialog.classList.add("positioned");
        Object.assign(dialog.style, {
            left: left+"px", top: top+"px", width: width+"px", height: height+"px"
        });
        layouts.set(dialog.dataset.key, {left, top, width, height});
    }
    function bind(handle, resize) {
        handle.addEventListener("pointerdown", start => {
            if (start.button !== 0 || !start.isPrimary || start.target.closest("button, p")) return;
            start.preventDefault();
            const {left, top, width, height} = dialog.getBoundingClientRect();
            handle.setPointerCapture(start.pointerId);
            handle.onpointermove = event => {
                if (event.pointerId !== start.pointerId) return;
                const dx = event.clientX - start.clientX;
                const dy = event.clientY - start.clientY;
                if (resize) {
                    place({left, top, width: Math.min(innerWidth-left,width+dx),
                        height: Math.min(innerHeight-top,height+dy)});
                } else {
                    place({left:left+dx, top:top+dy, width, height});
                }
            };
            handle.onlostpointercapture = () => { handle.onpointermove = null; };
        });
    }
    bind(dialog.querySelector("header"), false);
    bind(dialog.querySelector(".reportGrip"), true);
    function restore() {
        const layout = layouts.get(dialog.dataset.key);
        if (layout) place(layout);
        else {
            dialog.classList.remove("positioned");
            dialog.removeAttribute("style");
        }
    }
    window.addEventListener("resize", () => { if (dialog.open) restore(); });
    return restore;
})();

