#target indesign

(function () {
    if (app.documents.length === 0) {
        alert("Please open an InDesign document first.");
        return;
    }

    var doc = app.activeDocument;
    var activePage = app.activeWindow.activePage;

    // 1. Read clipboard directly via OS
    var rawCode = "";
    if (File.fs === "Macintosh") {
        rawCode = app.doScript('return (the clipboard as text)', ScriptLanguage.APPLESCRIPT_LANGUAGE);
    } else {
        var vbs = 'Set objHTML = CreateObject("htmlfile")\n' +
                  'returnValue = objHTML.ParentWindow.ClipboardData.GetData("text")';
        rawCode = app.doScript(vbs, ScriptLanguage.VISUAL_BASIC);
    }

    if (!rawCode) {
        alert("Clipboard is empty or unreadable.");
        return;
    }

    // 2. Extract and clean SVG markup
    var svgStart = rawCode.indexOf("<svg");
    var svgEnd = rawCode.lastIndexOf("</svg>");
    if (svgStart === -1 || svgEnd === -1) {
        alert("Clipboard does not contain valid <svg>...</svg> code.");
        return;
    }

    var cleanSVG = rawCode.substring(svgStart, svgEnd + 6);
    cleanSVG = cleanSVG.replace(/\r\n?/g, "\n");
    cleanSVG = cleanSVG.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");

    if (cleanSVG.indexOf("xmlns=") === -1) {
        cleanSVG = cleanSVG.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    cleanSVG = '<?xml version="1.0" encoding="UTF-8"?>\n' + cleanSVG;

    // 3. Write to temporary file
    var svgFile = new File(Folder.temp + "/pasted_svg_" + new Date().getTime() + ".svg");
    svgFile.encoding = "UTF-8";
    svgFile.lineFeed = "Unix";
    svgFile.open("w");
    svgFile.write(cleanSVG);
    svgFile.close();

    // 4. Place, embed via native menu action, and delete temp file
    try {
        var placedItems = activePage.place(svgFile);
        if (placedItems && placedItems.length > 0) {
            var graphic = placedItems[0];
            var frame = graphic.parent;

            // Select the graphic itself so the Links panel targets it
            app.select(graphic);
            $.sleep(100);

            // Try native Embed Link menu action first, fallback to unlink()
            var embedAction = app.menuActions.itemByName("$ID/Embed Link");
            if (embedAction.isValid && embedAction.enabled) {
                embedAction.invoke();
            } else if (graphic.itemLink && graphic.itemLink.isValid) {
                graphic.itemLink.unlink();
            }

            // Verify the link is actually embedded before deleting the temp file
            var isEmbedded = !graphic.itemLink || 
                             !graphic.itemLink.isValid || 
                             graphic.itemLink.status === LinkStatus.LINK_EMBEDDED;

            if (isEmbedded && svgFile.exists) {
                svgFile.remove();
            }

            app.select(frame);
        }
    } catch (err) {
        alert("Error placing or embedding SVG:\n" + err.message);
    }
})();