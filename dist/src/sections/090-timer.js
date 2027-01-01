// ===== TIMER =====
function alertCountdown(target,reference,finished){
    const remaining=target-reference;
    if(remaining<=0) return finished;
    const seconds=Math.floor(remaining/1000);
    const days=Math.floor(seconds/86400);
    const clock=[Math.floor(seconds/3600)%24,Math.floor(seconds/60)%60,seconds%60]
        .map(value=>String(value).padStart(2,"0")).join(":");
    return (days ? days+(days===1 ? " day " : " days ") : "")+clock;
}

function renderAlertTimes(alert){
    const reference=getActiveTimestamp();
    function line(label,value,finished){
        const target=Date.parse(value);
        if(!Number.isFinite(target)) return "<b>"+label+":</b> N/A<br>";
        const timer='<span class="timer" data-target="'+target+'" data-finished="'+finished+'">'+
            alertCountdown(target,reference,finished)+'</span>';
        return "<b>"+label+":</b> "+new Date(target).toLocaleString()+"<br>"+
            "<b>"+label+" in:</b> "+timer+"<br>";
    }
    return line("Message expires",alert.expires,"Expired")+
        line("Event ends",alert.ends,"Ended");
}

setInterval(()=>{
    const reference=getActiveTimestamp();
    document.querySelectorAll(".timer[data-target]").forEach(el=>{
        el.textContent=alertCountdown(Number(el.dataset.target),reference,el.dataset.finished);
    });
},1000);
