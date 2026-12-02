// =====================================================================
// DATA LOADER — used by Daily Guess and Bag Sim
// Reads the item lists straight out of script_wb.js / script_s.js / script.js,
// so new items you add there show up here automatically.
// =====================================================================
window.loadTrackerData = function (file) {
    return fetch(file, { cache: 'no-cache' })
        .then(r => {
            if (!r.ok) throw new Error('Could not load ' + file);
            return r.text();
        })
        .then(text => {
            const start = text.indexOf('const data = [');
            if (start < 0) throw new Error('No data in ' + file);
            const open = text.indexOf('[', start);
            const end = text.indexOf('\n];', open);
            const arrayText = text.slice(open, end + 2);
            // The data file only holds plain objects, so this is safe to read
            return (new Function('return ' + arrayText))();
        });
};
