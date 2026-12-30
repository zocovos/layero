/*
    Layero Test
    Checks the functions of Layero.jsx in After Effects and shows a report

    Version: 1.0
    Developer: Zocovos

    Copyright 2026 Zocovos

    Licensed under the Apache License, Version 2.0 (the "License");
    you may not use this file except in compliance with the License.
    You may obtain a copy of the License at

        http://www.apache.org/licenses/LICENSE-2.0

    Unless required by applicable law or agreed to in writing, software
    distributed under the License is distributed on an "AS IS" BASIS,
    WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
    See the License for the specific language governing permissions and
    limitations under the License.
*/

/*
    Keep this file next to Layero.jsx, then choose File > Scripts > Run Script File.
    Only the items made by the test are removed at the end. Existing items are kept.
*/

(function () {

    var TITLE = 'Layero Test';

    /* Largest accepted difference, in frames and in pixels. */
    var FRAME_TOLERANCE = 0.02;
    var PIXEL_TOLERANCE = 0.5;

    /* The part of a frame that can come from rounding. A time that is this much later than the beginning of
       a frame certainly belongs to this frame. Layers can start or end only 0.001 frames after a frame. */
    var ROUNDING = 0.0003;

    var layero;
    var frameDuration;
    var existingIds;
    var results = [];
    var currentResult;


    /* ---------- Checks ---------- */

    function check(description, isCorrect, detail) {
        currentResult.count++;
        if (!isCorrect) currentResult.failures.push(description + (detail ? ' [' + detail + ']' : ''));
    }

    function checkEqual(description, actual, expected) {
        check(description, actual === expected, actual + ', expected ' + expected);
    }

    /* Compares a time in seconds with an expected number of frames. */
    function checkFrames(description, seconds, expectedFrames) {
        var frames = seconds / frameDuration;
        check(description, Math.abs(frames - expectedFrames) < FRAME_TOLERANCE, 'frame ' + frames + ', expected ' + expectedFrames);
    }

    function checkSpan(description, layer, startFrame, endFrame) {
        checkFrames(description + ', in point', layer.inPoint, startFrame);
        checkFrames(description + ', out point', layer.outPoint, endFrame);
    }

    function checkPoint(description, actual, expected) {
        var distance = Math.max(Math.abs(actual[0] - expected[0]), Math.abs(actual[1] - expected[1]));
        check(description, distance < PIXEL_TOLERANCE, actual.join(', ') + ', expected ' + expected.join(', '));
    }

    function getSeconds() {
        return new Date().getTime() / 1000;
    }

    /* Returns the IDs of all items in the project. */
    function getItemIds() {
        var ids = {};
        for (var i = 1; i <= app.project.numItems; i++) ids['id' + app.project.item(i).id] = true;
        return ids;
    }

    /* Removes the items made by the test. Existing items are kept. */
    function removeTestItems() {
        for (var i = app.project.numItems; i >= 1; i--) {
            /* Removing a folder also removes its contents, so the count can drop by more than one. */
            if (i > app.project.numItems) continue;

            var item = app.project.item(i);
            if (existingIds['id' + item.id] !== true) item.remove();
        }
    }

    /* Runs one group of checks. An error counts as a failure and does not stop the other groups.
       Layero reads all names in the project, so the items of the previous group are removed first
       to keep the test fast. */
    function runGroup(name, run) {
        currentResult = { name: name, count: 0, failures: [], note: '', seconds: 0 };
        results.push(currentResult);

        var startTime = getSeconds();
        try {
            removeTestItems();
            run();
        } catch (error) {
            check('Error', false, error.message + ', line ' + error.line);
        }
        currentResult.seconds = getSeconds() - startTime;
    }


    /* ---------- Helpers ---------- */

    function showMismatch(file) {
        alert('This file is not a version of Layero that this test can check:\n\n' + file.fsName +
            '\n\nUse Layero.jsx and Test.jsx from the same release.', TITLE, true);
    }

    /* Loads Layero without its panel and returns the functions to test. Tells the user and
       returns null when that is not possible. A cancelled file dialog needs no message. */
    function loadLayero() {
        var file = new File(new File($.fileName).parent.fsName + '/Layero.jsx');
        if (!file.exists) file = File.openDialog('Select Layero.jsx');
        if (!file) return null;

        file.encoding = 'UTF-8';
        if (!file.open('r')) {
            alert('This file could not be opened:\n\n' + file.fsName + '\n\n' + file.error, TITLE, true);
            return null;
        }
        var code = file.read();
        file.close();

        var ending = /buildPanel\(\);\s*\}\)\(this\);\s*$/;
        if (!ending.test(code)) {
            showMismatch(file);
            return null;
        }

        /* A function that is missing in another version causes an error here. */
        var target = {};
        try {
            eval(code.replace(ending,
                'hostObject.add = addLayers;' +
                'hostObject.center = centerLayers;' +
                'hostObject.compose = composeLayers;' +
                'hostObject.layerTypes = LAYER_TYPES;' +
                'hostObject.options = ADD_OPTIONS;' +
                'hostObject.actions = ACTIONS;' +
                'hostObject.outerSwitches = OUTER_SWITCHES;' +
                'hostObject.adjustmentCommand = ADJUSTMENT_COMMAND;' +
                'hostObject.centerWarnings = CENTER_WARNINGS;' +
                'hostObject.warnings = COMPOSE_WARNINGS;' +
                'hostObject.createReport = createReport;' +
                'hostObject.reportError = reportError;' +
                'hostObject.getNotice = getNotice;' +
                'hostObject.listNames = listNames;' +
                'hostObject.getNextNumber = getNextNumber;' +
                'hostObject.removeTrailingNumber = removeTrailingNumber;' +
                '})(target);'));
        } catch (error) {
            showMismatch(file);
            return null;
        }
        return target;
    }

    /* Creates and opens a composition. Frame numbers refer to the latest one from here on. */
    function createComposition(name, frameRate, duration) {
        var composition = app.project.items.addComp(name, 1920, 1080, 1, duration || 10, frameRate);
        frameDuration = composition.frameDuration;
        composition.openInViewer();
        return composition;
    }

    function setSpan(layer, startFrame, endFrame) {
        layer.inPoint = startFrame * frameDuration;
        layer.outPoint = endFrame * frameDuration;
    }

    function createSolid(composition, name, startFrame, endFrame) {
        var layer = composition.layers.addSolid([0.2, 0.4, 0.6], name, 200, 100, 1);
        layer.name = name;
        setSpan(layer, startFrame, endFrame);
        return layer;
    }

    /* Since After Effects 23, a track matte can be any layer, and several layers can share it. Before,
       it was always the layer directly above. */
    function hasFreeMattes() {
        return parseFloat(app.version) >= 23;
    }

    /* Links a track matte in the way of the running version, and hides it like After Effects does in
       the Timeline panel. The matte must be directly above. */
    function setMatte(fillLayer, matteLayer) {
        if (hasFreeMattes()) {
            fillLayer.setTrackMatte(matteLayer, TrackMatteType.ALPHA);
        } else {
            fillLayer.trackMatteType = TrackMatteType.ALPHA;
        }
        matteLayer.enabled = false;
    }

    function selectLayers(composition, layers) {
        var i;
        for (i = 1; i <= composition.numLayers; i++) composition.layer(i).selected = false;
        for (i = 0; i < layers.length; i++) layers[i].selected = true;
    }

    function getLayerNames(composition) {
        var names = [];
        for (var i = 1; i <= composition.numLayers; i++) names.push(composition.layer(i).name);
        return names;
    }

    function findLayer(composition, name) {
        for (var i = 1; i <= composition.numLayers; i++) {
            if (composition.layer(i).name === name) return composition.layer(i);
        }
        throw new Error('Layer not found: ' + name);
    }

    function getType(label) {
        for (var i = 0; i < layero.layerTypes.length; i++) {
            if (layero.layerTypes[i].label === label) return layero.layerTypes[i];
        }
        throw new Error('Layer type not found: ' + label);
    }

    /* Selects layers, adds a layer type, and turns on the options named in the text. */
    function add(composition, layers, layerType, optionNames) {
        selectLayers(composition, layers);
        layero.add(composition, layerType, {
            threeD: optionNames.indexOf('3D') !== -1,
            batch: optionNames.indexOf('Batch') !== -1,
            frame: optionNames.indexOf('Frame') !== -1,
            parent: optionNames.indexOf('Parent') !== -1
        });
    }

    /* Checks that Compose reports no layer that may look different. */
    function checkNoReport(report) {
        for (var i = 0; i < layero.warnings.length; i++) {
            var key = layero.warnings[i].key;
            checkEqual('Report, ' + key, report[key].join(', '), '');
        }
    }

    function compose(composition, layers) {
        selectLayers(composition, layers);
        return layero.compose(composition);
    }

    /* Returns the frames that show a layer. When it starts between two frames, After Effects decides
       whether the first one of them counts. */
    function getFrames(layer) {
        var firstFrame = Math.min(layer.inPoint, layer.outPoint) / frameDuration;
        var frames = {
            start: Math.floor(firstFrame + ROUNDING),
            end: Math.ceil(Math.max(layer.inPoint, layer.outPoint) / frameDuration - ROUNDING)
        };
        if (firstFrame - frames.start > ROUNDING && frames.start + 1 < frames.end && !isShownAt(layer, frames.start)) frames.start++;
        return frames;
    }

    /* Tells whether After Effects shows a layer at a frame. The time is a little later than the beginning
       of the frame, so that rounding cannot turn it into the frame before. */
    function isShownAt(layer, frame) {
        return layer.activeAtTime((frame + ROUNDING) * frameDuration);
    }

    /* Returns the numbers of all frames up to the given one that show a layer. For a composed layer, the
       layer inside must be shown at the same time. */
    function getShownFrames(layer, lastFrame, isComposed) {
        var frames = [];
        for (var i = 0; i <= lastFrame; i++) {
            if (!isShownAt(layer, i)) continue;
            if (isComposed && !layer.source.layer(1).activeAtTime((i + ROUNDING) * frameDuration - layer.startTime)) continue;
            frames.push(i);
        }
        return frames.join(', ');
    }

    /* Checks that the first and the last frame of a composed layer are not empty. The layer inside is the
       one with the given name, or the first one. */
    function checkNoEmptyFrames(description, outerLayer, innerName) {
        var composition = outerLayer.source;
        var layer = innerName ? findLayer(composition, innerName) : composition.layer(1);
        var length = composition.duration / composition.frameDuration;
        check(description + ', whole frames', Math.abs(length - Math.round(length)) < FRAME_TOLERANCE, 'length ' + length);
        check(description + ', first frame', layer.activeAtTime(ROUNDING * composition.frameDuration));
        check(description + ', last frame', layer.activeAtTime((Math.round(length) - 1 + ROUNDING) * composition.frameDuration), 'length ' + length);
    }

    /* Checks a composed layer against the frames that the original layer covered. */
    function checkComposed(description, composition, index, name, frames) {
        var length = frames.end - frames.start;
        var outerLayer = composition.layer(index);
        var newComposition = outerLayer.source;
        var innerFrames = getFrames(newComposition.layer(1));

        checkEqual(description + ', name', newComposition.name, name);
        checkEqual(description + ', number of layers', newComposition.numLayers, 1);
        checkEqual(description + ', width', newComposition.width, composition.width);
        checkEqual(description + ', height', newComposition.height, composition.height);
        checkFrames(description + ', frame duration', newComposition.frameDuration, 1);
        checkFrames(description + ', duration', newComposition.duration, length);
        checkFrames(description + ', work area start', newComposition.workAreaStart, 0);
        checkFrames(description + ', work area duration', newComposition.workAreaDuration, length);
        checkEqual(description + ', first frame inside', innerFrames.start, 0);
        checkEqual(description + ', last frame inside', innerFrames.end, length);
        checkFrames(description + ', start time', outerLayer.startTime, frames.start);
        checkSpan(description, outerLayer, frames.start, frames.end);
        check(description + ', selected', outerLayer.selected);
    }

    /* Returns where the corner of a layer appears in the composition at a frame. For a composed layer,
       it is the corner of the layer inside: the one with the given name, or the first one. */
    function getCorner(composition, layer, frame, innerName) {
        var point = [0, 0];

        if (layer.source instanceof CompItem) {
            layer.source.time = frame * frameDuration - layer.startTime;
            point = (innerName ? findLayer(layer.source, innerName) : layer.source.layer(1)).sourcePointToComp(point);
        }
        composition.time = frame * frameDuration;
        return layer.sourcePointToComp(point);
    }

    /* Moves a layer from one position to another. */
    function animatePosition(layer, startFrame, startPosition, endFrame, endPosition) {
        layer.transform.position.setValueAtTime(startFrame * frameDuration, startPosition);
        layer.transform.position.setValueAtTime(endFrame * frameDuration, endPosition);
    }

    /* Scales a layer from one size to another, in percent. */
    function animateScale(layer, startFrame, startScale, endFrame, endScale) {
        layer.transform.scale.setValueAtTime(startFrame * frameDuration, [startScale, startScale]);
        layer.transform.scale.setValueAtTime(endFrame * frameDuration, [endScale, endScale]);
    }

    /* Returns the setting of the first effect of a layer. */
    function getReference(layer) {
        return layer.property('ADBE Effect Parade').property(1).property(1);
    }

    /* Adds an effect that refers to the layer with the given number. */
    function setReference(layer, targetIndex) {
        layer.property('ADBE Effect Parade').addProperty('ADBE Layer Control');
        getReference(layer).setValue(targetIndex);
    }

    /* Checks that a layer inside a composed one is completely inside the frame at its first frame. */
    function checkInsideFrame(description, outerLayer) {
        var composition = outerLayer.source;
        var layer = composition.layer(1);
        composition.time = 0;

        var bounds = layer.sourceRectAtTime(0, true);
        var first = layer.sourcePointToComp([bounds.left, bounds.top]);
        var last = layer.sourcePointToComp([bounds.left + bounds.width, bounds.top + bounds.height]);
        check(description + ', inside the frame', first[0] > -PIXEL_TOLERANCE && first[1] > -PIXEL_TOLERANCE &&
            last[0] < composition.width + PIXEL_TOLERANCE && last[1] < composition.height + PIXEL_TOLERANCE, first.join(', ') + ' to ' + last.join(', '));
    }

    /* Checks how wide a solid from createSolid is drawn inside a composed layer. */
    function checkInnerWidth(description, outerLayer, expectedWidth) {
        var layer = outerLayer.source.layer(1);
        var left = layer.sourcePointToComp([0, 0]);
        var right = layer.sourcePointToComp([200, 0]);
        check(description + ', width inside', Math.abs(right[0] - left[0] - expectedWidth) < PIXEL_TOLERANCE,
            (right[0] - left[0]) + ', expected ' + expectedWidth);
    }

    /* Returns a function that gives the same series of whole numbers in every run. */
    function createNumberSeries(seed) {
        return function (minimum, maximum) {
            seed = (seed * 1309 + 13849) % 65536;
            return minimum + seed % (maximum - minimum + 1);
        };
    }


    /* ---------- Compose ---------- */

    /* Fixed and varied time spans, including ones outside the composition. */
    function testComposeTimes(frameRate) {
        var composition = createComposition('Times ' + frameRate, frameRate);
        var spans = [[0, 100], [10, 41], [-7, 20], [150, 900], [33, 34], [1500, 1530]];
        var nextNumber = createNumberSeries(Math.round(frameRate * 100));
        var layers = [];
        var i;

        for (i = 0; i < 6; i++) {
            var start = nextNumber(-50, 700);
            spans.push([start, start + nextNumber(1, 300)]);
        }
        for (i = spans.length - 1; i >= 0; i--) {
            layers.unshift(createSolid(composition, 'Time ' + frameRate + ' No ' + i, spans[i][0], spans[i][1]));
        }
        var otherLayer = createSolid(composition, 'Other', 5, 50);
        otherLayer.moveToEnd();
        compose(composition, layers);

        checkEqual('Number of layers', composition.numLayers, spans.length + 1);
        for (i = 0; i < spans.length; i++) {
            checkComposed('Frames ' + spans[i].join(' to '), composition, i + 1, 'Time ' + frameRate + ' No ' + i + ' Comp 1',
                { start: spans[i][0], end: spans[i][1] });
        }
        checkSpan('Unselected layer', otherLayer, 5, 50);
        check('Unselected layer, selection', !otherLayer.selected);
        checkEqual('Unselected layer, position', otherLayer.index, composition.numLayers);
        check('Composition stays open', app.project.activeItem.id === composition.id);
    }

    /* Rounding errors grow with time, so late frames are checked in a long composition. */
    function testComposeLateTimes() {
        var composition = createComposition('Late', 29.97, 7200);
        compose(composition, [createSolid(composition, 'Late', 200001, 200032)]);
        checkComposed('Late frames', composition, 1, 'Late Comp 1', { start: 200001, end: 200032 });
    }

    function testComposePartialFrames() {
        var composition = createComposition('Partial', 25);
        var layer = createSolid(composition, 'Partial', 0, 50);
        setSpan(layer, 10.4, 20.6);
        var frames = getFrames(layer);

        composition.workAreaStart = 60 * frameDuration;
        compose(composition, [layer]);
        checkComposed('Partial frames', composition, 1, 'Partial Comp 1', frames);

        /* Even a layer shorter than one frame needs a composition of one frame. */
        layer = createSolid(composition, 'Tiny', 0, 50);
        setSpan(layer, 12.004, 12.008);
        compose(composition, [layer]);
        var tinyLayer = findLayer(composition, 'Tiny Comp 1');
        checkFrames('Tiny, duration', tinyLayer.source.duration, 1);
        checkSpan('Tiny', tinyLayer, 12, 13);
    }

    /* After Effects gives the new composition the frame rate of the source, such as 23.976 for a clip in a
       composition with 24 frames per second. Layero must restore the one of the original composition. The
       new composition must not get an empty frame, and the layer must be shown at the same frames as
       before. */
    function testComposeFrameRates(outerRate, sourceRate) {
        var source = createComposition('Rate Source', outerRate);
        var composition = createComposition('Rate ' + outerRate, outerRate);
        var names = ['Rate Whole', 'Rate Later', 'Rate Trimmed'];
        var layers = [];
        var spans = [];
        var shownFrames = [];
        var i;

        for (i = 0; i < names.length; i++) {
            layers.push(composition.layers.add(source));
            layers[i].name = names[i];
        }
        /* The frame rate is changed when the source is already in use. */
        source.frameRate = sourceRate;
        source.duration = 24 * source.frameDuration;
        layers[1].startTime = 10 * frameDuration;
        for (i = 0; i < 2; i++) layers[i].outPoint = layers[i].startTime + source.duration;
        setSpan(layers[2], 3, 8);
        for (i = 0; i < names.length; i++) {
            spans.push(getFrames(layers[i]));
            shownFrames.push(getShownFrames(layers[i], 90, false));
        }

        checkNoReport(compose(composition, layers));
        for (i = 0; i < names.length; i++) {
            var outerLayer = findLayer(composition, names[i] + ' Comp 1');
            checkNoEmptyFrames(names[i], outerLayer);
            checkSpan(names[i], outerLayer, spans[i].start, spans[i].end);
            checkFrames(names[i] + ', frame duration', outerLayer.source.frameDuration, 1);
            checkFrames(names[i] + ', duration', outerLayer.source.duration, spans[i].end - spans[i].start);
            checkEqual(names[i] + ', shown frames', getShownFrames(outerLayer, 90, true), shownFrames[i]);
        }
    }

    /* The layers of a clip with another frame rate are linked again at an exact time, so nothing moves. Here
       the clip moves fast, so that even a part of a frame would show. */
    function testComposeMovingClip(outerRate, sourceRate) {
        var source = createComposition('Swift Source', sourceRate, 4);
        var composition = createComposition('Swift ' + outerRate, outerRate);
        var clipLayer = composition.layers.add(source);
        var matteLayer = createSolid(composition, 'Swift Matte', 0, 90);
        var frames = [7, 20, 41];
        var corners = [];
        var i;

        composition.time = 0;
        clipLayer.name = 'Swift Clip';
        clipLayer.transform.scale.setValue([20, 20]);
        setSpan(clipLayer, 5, 45);
        setMatte(clipLayer, matteLayer);
        matteLayer.parent = clipLayer;
        animatePosition(clipLayer, 0, [300, 200], 30, [1700, 900]);
        for (i = 0; i < frames.length; i++) corners.push(getCorner(composition, matteLayer, frames[i]));

        composition.time = 13 * frameDuration;
        checkEqual('Displaced layers', compose(composition, [clipLayer]).displacedNames.join(', '), '');
        var outerLayer = findLayer(composition, 'Swift Clip Comp 1');
        for (i = 0; i < frames.length; i++) {
            checkPoint('Matte at frame ' + frames[i], getCorner(composition, outerLayer, frames[i], 'Swift Matte'), corners[i]);
        }
    }

    /* After a change of the frame rate, layers can start and end between two frames. */
    function testComposeChangedFrameRate(oldRate, newRate) {
        var composition = createComposition('Changed ' + newRate, oldRate);
        var spans = [[0, 24], [24, 48], [31, 77]];
        var layers = [];
        var shownFrames = [];
        var i;

        for (i = 0; i < spans.length; i++) layers.push(createSolid(composition, 'Changed ' + i, spans[i][0], spans[i][1]));
        composition.frameRate = newRate;
        frameDuration = composition.frameDuration;
        for (i = 0; i < layers.length; i++) shownFrames.push(getShownFrames(layers[i], 200, false));

        checkNoReport(compose(composition, layers));
        for (i = 0; i < layers.length; i++) {
            var outerLayer = findLayer(composition, 'Changed ' + i + ' Comp 1');
            checkNoEmptyFrames('Layer ' + i, outerLayer);
            checkEqual('Layer ' + i + ', shown frames', getShownFrames(outerLayer, 200, true), shownFrames[i]);
            checkFrames('Layer ' + i + ', duration', outerLayer.source.duration, shownFrames[i].split(', ').length);
        }
    }

    /* After a small change of the frame rate, layers can start and end just after a frame, such as 0.005
       frames. This is not rounding: where one layer ends and the next one starts, every frame must still
       show exactly the layer that it showed before. No frame can be lost or empty. */
    function testComposeNeighbors(oldRate, newRate) {
        var composition = createComposition('Neighbors ' + newRate, oldRate);
        var cuts = [0, 1, 2, 5, 9, 10, 11, 48, 100, 140];
        var layers = [];
        var shownFrames = [];
        var i;

        for (i = 0; i + 1 < cuts.length; i++) layers.push(createSolid(composition, 'Neighbor ' + i, cuts[i], cuts[i + 1]));
        composition.frameRate = newRate;
        frameDuration = composition.frameDuration;
        for (i = 0; i < layers.length; i++) shownFrames.push(getShownFrames(layers[i], 145, false));

        checkNoReport(compose(composition, layers));
        for (i = 0; i < layers.length; i++) {
            /* A layer that is shorter than a frame now can be at no frame at all. */
            if (shownFrames[i] === '') continue;
            var outerLayer = findLayer(composition, 'Neighbor ' + i + ' Comp 1');
            checkNoEmptyFrames('Layer ' + i, outerLayer);
            checkEqual('Layer ' + i + ', shown frames', getShownFrames(outerLayer, 145, true), shownFrames[i]);
        }
    }

    function testComposeStretch(stretch) {
        var name = 'Stretch ' + stretch;
        var composition = createComposition(name, 25);
        var layer = createSolid(composition, name, 20, 60);
        layer.stretch = stretch;
        var frames = getFrames(layer);

        compose(composition, [layer]);
        checkComposed(name, composition, 1, name + ' Comp 1', frames);
    }

    /* The content must keep its timing: keyframes and the start of a trimmed source. */
    function testComposeContent() {
        var source = createComposition('Content Source', 25);
        var composition = createComposition('Content', 25);
        var layer = composition.layers.add(source);
        layer.name = 'Content';
        layer.startTime = 5 * frameDuration;
        setSpan(layer, 10, 40);
        layer.transform.opacity.setValueAtTime(15 * frameDuration, 50);
        layer.transform.opacity.setValueAtTime(30 * frameDuration, 100);
        layer.property('ADBE Mask Parade').addProperty('ADBE Mask Atom');
        layer.property('ADBE Effect Parade').addProperty('ADBE Gaussian Blur 2');

        compose(composition, [layer]);
        checkComposed('Content', composition, 1, 'Content Comp 1', { start: 10, end: 40 });

        var outerLayer = composition.layer(1);
        var innerLayer = outerLayer.source.layer(1);
        checkEqual('Source', innerLayer.source.id, source.id);
        checkFrames('Source start', innerLayer.startTime, -5);
        checkFrames('First keyframe', innerLayer.transform.opacity.keyTime(1), 5);
        checkFrames('Second keyframe', innerLayer.transform.opacity.keyTime(2), 20);
        checkEqual('Masks inside', innerLayer.property('ADBE Mask Parade').numProperties, 1);
        checkEqual('Effects inside', innerLayer.property('ADBE Effect Parade').numProperties, 1);
        checkEqual('Masks outside', outerLayer.property('ADBE Mask Parade').numProperties, 0);
        checkEqual('Effects outside', outerLayer.property('ADBE Effect Parade').numProperties, 0);
    }

    function testComposeTypes() {
        var composition = createComposition('Types', 25);
        var layers = [
            composition.layers.addText('Text'),
            composition.layers.addShape(),
            composition.layers.addNull(),
            composition.layers.addCamera('Camera', [960, 540]),
            composition.layers.addLight('Light', [960, 540]),
            createSolid(composition, 'Adjustment', 0, 10),
            createSolid(composition, '3D', 0, 10)
        ];
        var i;

        layers[5].adjustmentLayer = true;
        layers[6].threeDLayer = true;
        for (i = 0; i < layers.length; i++) {
            layers[i].name = 'Type ' + i;
            setSpan(layers[i], 10, 40);
        }
        var names = getLayerNames(composition);
        compose(composition, layers);

        for (i = 0; i < names.length; i++) {
            checkComposed(names[i], composition, i + 1, names[i] + ' Comp 1', { start: 10, end: 40 });
        }
        check('Adjustment switch', findLayer(composition, 'Type 5 Comp 1').source.layer(1).adjustmentLayer);
        check('3D switch', findLayer(composition, 'Type 6 Comp 1').source.layer(1).threeDLayer);
    }

    function testComposeNames() {
        var composition = createComposition('Names', 25);
        var names = ['a+b (x) [1] $& \\ / ?', '\u0130\u011Fde \u015E\u00F6len \u0131\u015F\u0131k', '100%', 'Null 7', '...'];
        var layers = [];
        var i;

        for (i = names.length - 1; i >= 0; i--) layers.unshift(createSolid(composition, names[i], 0, 10));
        compose(composition, layers);
        for (i = 0; i < names.length; i++) checkEqual('Name ' + names[i], composition.layer(i + 1).source.name, names[i] + ' Comp 1');

        /* Compositions with the same name continue the highest number, whatever its case. */
        layers = [createSolid(composition, 'Twin', 0, 10), createSolid(composition, 'Twin', 0, 10)];
        app.project.items.addComp('twin comp 7', 100, 100, 1, 1, 25);
        compose(composition, layers);
        checkEqual('Equal names', [composition.layer(1).source.name, composition.layer(2).source.name].sort().join(', '),
            'Twin Comp 8, Twin Comp 9');

        compose(composition, [findLayer(composition, 'Twin Comp 8')]);
        checkEqual('Composed twice', findLayer(composition, 'Twin Comp 8 Comp 1').source.layer(1).name, 'Twin Comp 8');
    }

    function testComposeLongText() {
        var composition = createComposition('Long Text', 25);
        var text = 'Long text';
        while (text.length < 300) text += ' with many words';

        compose(composition, [composition.layers.addText(text)]);
        check('Composed', composition.layer(1).source instanceof CompItem);
        checkEqual('Text', composition.layer(1).source.layer(1).property('ADBE Text Properties').property('ADBE Text Document').value.text, text);
    }

    /* The time code of the first frame must not affect any time. */
    function testComposeStartTimeCode() {
        var composition = createComposition('Time Code', 25);
        composition.displayStartTime = 3600;
        compose(composition, [createSolid(composition, 'Time Code', 10, 40)]);
        checkComposed('Time code', composition, 1, 'Time Code Comp 1', { start: 10, end: 40 });

        add(composition, [composition.layer(1)], getType('Null Object'), '');
        checkSpan('Added layer', composition.layer(1), 10, 40);
    }

    /* A child must keep following its animated parent. */
    function testComposeChild() {
        var composition = createComposition('Child', 25);
        var parentLayer = createSolid(composition, 'Family Parent', 0, 100);
        var childLayer = createSolid(composition, 'Family Child', 10, 40);
        var lastTime = 50 * frameDuration;
        var frames = [10, 12, 20, 25, 38, 39];
        var corners = [];
        var i;

        parentLayer.transform.position.setValueAtTime(0, [700, 400]);
        parentLayer.transform.position.setValueAtTime(lastTime, [1200, 700]);
        parentLayer.transform.rotation.setValueAtTime(0, 0);
        parentLayer.transform.rotation.setValueAtTime(lastTime, 60);
        parentLayer.transform.scale.setValueAtTime(0, [100, 100]);
        parentLayer.transform.scale.setValueAtTime(lastTime, [150, 150]);
        childLayer.transform.position.setValueAtTime(10 * frameDuration, [900, 500]);
        childLayer.transform.position.setValueAtTime(40 * frameDuration, [1000, 500]);
        composition.time = 5 * frameDuration;
        childLayer.parent = parentLayer;
        for (i = 0; i < frames.length; i++) corners.push(getCorner(composition, childLayer, frames[i]));

        composition.time = 20 * frameDuration;
        compose(composition, [childLayer]);
        var outerLayer = composition.layer(1);
        checkComposed('Child', composition, 1, 'Family Child Comp 1', { start: 10, end: 40 });
        check('Parent is kept', outerLayer.parent !== null && outerLayer.parent.index === parentLayer.index);
        for (i = 0; i < frames.length; i++) {
            checkPoint('Position at frame ' + frames[i], getCorner(composition, outerLayer, frames[i]), corners[i]);
        }

        compose(composition, [composition.layer(1), composition.layer(2)]);
        check('Parent and child together', composition.layer(1).parent !== null && composition.layer(1).parent.index === 2);
    }

    /* The motion of a kept parent acts on the new layer, which needs the blur of the old one. */
    function testComposeMotionBlur() {
        var composition = createComposition('Motion Blur', 25);
        var parentLayer = createSolid(composition, 'Blur Parent', 0, 50);
        var plainLayer = createSolid(composition, 'Blur Off', 0, 50);
        var blurredLayer = createSolid(composition, 'Blur On', 0, 50);
        plainLayer.parent = parentLayer;
        blurredLayer.parent = parentLayer;
        blurredLayer.motionBlur = true;

        compose(composition, [blurredLayer, plainLayer]);
        var outerLayer = findLayer(composition, 'Blur On Comp 1');
        check('Switch outside', outerLayer.motionBlur);
        check('Switch inside', outerLayer.source.layer(1).motionBlur);
        check('Switch stays off', !findLayer(composition, 'Blur Off Comp 1').motionBlur);
    }

    /* The result must not depend on the current time. The parent moves through the frame, so it is
       outside before and after the time span of the layer. */
    function testComposeChildAtOtherTime(description, currentFrame) {
        var composition = createComposition('Fly ' + description, 25);
        var parentLayer = createSolid(composition, 'Fly Parent', 0, 100);
        var childLayer = createSolid(composition, 'Fly Child', 20, 60);
        var positions = [[0, -3000], [20, 960], [60, 1100], [80, 5000]];
        var frames = [20, 35, 59];
        var corners = [];
        var i;

        for (i = 0; i < positions.length; i++) {
            parentLayer.transform.position.setValueAtTime(positions[i][0] * frameDuration, [positions[i][1], 540]);
        }
        composition.time = 20 * frameDuration;
        childLayer.transform.position.setValue([960, 540]);
        childLayer.parent = parentLayer;
        for (i = 0; i < frames.length; i++) corners.push(getCorner(composition, childLayer, frames[i]));

        composition.time = currentFrame * frameDuration;
        checkNoReport(compose(composition, [childLayer]));
        checkFrames('Current time', composition.time, currentFrame);
        var outerLayer = composition.layer(1);
        for (i = 0; i < frames.length; i++) {
            checkPoint('Position at frame ' + frames[i], getCorner(composition, outerLayer, frames[i]), corners[i]);
        }

        outerLayer.source.time = 0;
        var innerCorner = outerLayer.source.layer(1).sourcePointToComp([0, 0]);
        check('Inside the frame', innerCorner[0] >= 0 && innerCorner[0] <= 1920, innerCorner.join(', '));
    }

    /* A parent often starts at a scale of zero. A layer that is separated from it at this moment would
       stay invisible. */
    function testComposeScaledParent(currentFrame) {
        var composition = createComposition('Pop In', 25);
        var parentLayer = createSolid(composition, 'Pop Parent', 0, 100);
        var childLayer = createSolid(composition, 'Pop Child', 0, 100);
        var frames = [5, 12, 40];
        var corners = [];
        var i;

        childLayer.transform.position.setValue([1100, 600]);
        childLayer.parent = parentLayer;
        animateScale(parentLayer, 0, 0, 10, 100);
        for (i = 0; i < frames.length; i++) corners.push(getCorner(composition, childLayer, frames[i]));

        composition.time = currentFrame * frameDuration;
        checkNoReport(compose(composition, [childLayer]));
        checkFrames('Current time', composition.time, currentFrame);
        var outerLayer = findLayer(composition, 'Pop Child Comp 1');
        for (i = 0; i < frames.length; i++) {
            checkPoint('Position at frame ' + frames[i], getCorner(composition, outerLayer, frames[i]), corners[i]);
        }
        checkInnerWidth('Layer', outerLayer, 200);
    }

    /* The same for the layers that are linked to a composed one: a child, and its own track matte. */
    function testComposeScaledLayer() {
        var composition = createComposition('Pop Layer', 25);
        var fillLayer = createSolid(composition, 'Pop Fill', 0, 100);
        var matteLayer = createSolid(composition, 'Pop Matte', 0, 100);
        var childLayer = createSolid(composition, 'Pop Linked', 0, 100);
        childLayer.moveToEnd();
        setMatte(fillLayer, matteLayer);
        matteLayer.transform.position.setValue([1000, 560]);
        childLayer.transform.position.setValue([1100, 600]);
        matteLayer.parent = fillLayer;
        childLayer.parent = fillLayer;
        animateScale(fillLayer, 0, 0, 10, 100);
        var childCorner = getCorner(composition, childLayer, 40);
        var matteCorners = [getCorner(composition, matteLayer, 5), getCorner(composition, matteLayer, 40)];

        composition.time = 0;
        var report = compose(composition, [fillLayer]);
        checkEqual('Moving parents', report.parentNames.join(', '), 'Pop Fill');
        checkEqual('Displaced layers', report.displacedNames.join(', '), '');
        checkFrames('Current time', composition.time, 0);

        var outerLayer = findLayer(composition, 'Pop Fill Comp 1');
        checkEqual('Parent of the child', childLayer.parent.name, 'Pop Fill Comp 1');
        checkPoint('Child', getCorner(composition, childLayer, 40), childCorner);
        checkPoint('Matte at frame 5', getCorner(composition, outerLayer, 5, 'Pop Matte'), matteCorners[0]);
        checkPoint('Matte at frame 40', getCorner(composition, outerLayer, 40, 'Pop Matte'), matteCorners[1]);
    }

    /* A 3D layer cannot keep its parent, but it must not lose its size with it. A parent that is always
       scaled to zero leaves no size to restore, so the layer is reported. */
    function testComposeScaledToZero() {
        var composition = createComposition('Pop Lost', 25);
        var parentLayer = createSolid(composition, 'Lost Parent', 0, 100);
        var zeroParent = createSolid(composition, 'Lost Zero', 0, 100);
        var spatialLayer = createSolid(composition, 'Lost 3D', 0, 100);
        var childLayer = createSolid(composition, 'Lost Child', 0, 100);
        spatialLayer.threeDLayer = true;
        spatialLayer.parent = parentLayer;
        childLayer.parent = zeroParent;
        animateScale(parentLayer, 0, 0, 10, 100);
        zeroParent.transform.scale.setValue([0, 0]);

        composition.time = 0;
        var report = compose(composition, [spatialLayer, childLayer]);
        checkEqual('Displaced layers', report.displacedNames.join(', '), 'Lost Child');
        checkEqual('Detached layers', report.detachedNames.join(', '), 'Lost 3D');
        var scale = findLayer(composition, 'Lost 3D Comp 1').source.layer(1).transform.scale.value;
        check('Scale of the 3D layer', Math.abs(scale[0] - 100) < 1, scale.join(', '));
    }

    /* A layer is drawn as large as the frame allows. It is reported when its parent still enlarges it
       while it is visible. */
    function testComposeZoom() {
        var composition = createComposition('Zoom', 25);
        var parentLayer = createSolid(composition, 'Zoom Parent', 0, 50);
        var centerLayer = createSolid(composition, 'Zoom Center', 0, 50);
        var edgeLayer = createSolid(composition, 'Zoom Edge', 0, 50);
        edgeLayer.transform.position.setValue([1700, 540]);
        centerLayer.parent = parentLayer;
        edgeLayer.parent = parentLayer;
        animateScale(parentLayer, 0, 100, 49, 300);
        var corner = getCorner(composition, edgeLayer, 10);

        composition.time = 0;
        var report = compose(composition, [centerLayer, edgeLayer]);
        checkEqual('Less sharp layers', report.enlargedNames.join(', '), 'Zoom Edge');
        checkEqual('Cropped layers', report.croppedNames.join(', '), '');
        checkInnerWidth('Center', findLayer(composition, 'Zoom Center Comp 1'), 600);
        checkInsideFrame('Edge', findLayer(composition, 'Zoom Edge Comp 1'));
        checkPoint('Position of the edge layer', getCorner(composition, findLayer(composition, 'Zoom Edge Comp 1'), 10), corner);
    }

    /* A layer of a single frame is still shown at this frame, whatever rounding makes of its times. The
       parent is outside the frame at the current time. */
    function testComposeSingleFrames(frameRate) {
        var composition = createComposition('Single ' + frameRate, frameRate);
        var parentLayer = createSolid(composition, 'Single Parent', 0, 100);
        var layers = [];
        var i;

        for (i = 0; i < 40; i++) {
            layers.push(createSolid(composition, 'Single ' + i, i, i + 1));
            layers[i].parent = parentLayer;
        }
        animatePosition(parentLayer, 40, [960, 540], 60, [6000, 540]);
        composition.time = 80 * frameDuration;
        checkNoReport(compose(composition, layers));
        for (i = 0; i < layers.length; i++) checkInsideFrame('Frame ' + i, findLayer(composition, 'Single ' + i + ' Comp 1'));
    }

    /* Layers with different time spans follow the same moving parent, so no single current time fits
       all of them. */
    function testComposeSharedParent() {
        var composition = createComposition('Shared Parent', 25);
        var parentLayer = createSolid(composition, 'Common Parent', 0, 200);
        var names = ['Common Early', 'Common Middle', 'Common Late'];
        var spans = [[0, 40], [80, 120], [160, 200]];
        var layers = [];
        var corners = [];
        var i;

        parentLayer.transform.position.setValueAtTime(0, [300, 300]);
        parentLayer.transform.position.setValueAtTime(200 * frameDuration, [900, 600]);
        composition.time = 0;
        for (i = 0; i < names.length; i++) {
            layers.push(createSolid(composition, names[i], spans[i][0], spans[i][1]));
            layers[i].parent = parentLayer;
        }
        for (i = 0; i < names.length; i++) corners.push(getCorner(composition, layers[i], spans[i][0] + 15));

        composition.time = 100 * frameDuration;
        var report = compose(composition, layers);
        checkFrames('Current time', composition.time, 100);
        checkNoReport(report);
        for (i = 0; i < names.length; i++) {
            var outerLayer = findLayer(composition, names[i] + ' Comp 1');
            check(names[i] + ', parent', outerLayer.parent !== null && outerLayer.parent.name === 'Common Parent');
            checkPoint(names[i], getCorner(composition, outerLayer, spans[i][0] + 15), corners[i]);
        }
    }

    /* Three generations are composed at once. Every link and every position must be kept. */
    function testComposeFamily() {
        var composition = createComposition('Family', 25);
        var names = ['Grandparent', 'Parent', 'Child'];
        var layers = [];
        var corners = [];
        var i;

        for (i = 0; i < names.length; i++) {
            layers.push(createSolid(composition, names[i], 0, 50));
            layers[i].transform.position.setValue([500 + 200 * i, 300 + 100 * i]);
            layers[i].transform.rotation.setValue(20 * i);
        }
        layers[1].parent = layers[0];
        layers[2].parent = layers[1];
        for (i = 0; i < names.length; i++) corners.push(getCorner(composition, layers[i], 10));

        checkNoReport(compose(composition, layers));
        for (i = 0; i < names.length; i++) {
            checkPoint(names[i], getCorner(composition, findLayer(composition, names[i] + ' Comp 1'), 10), corners[i]);
        }
        checkEqual('Parent of the child', findLayer(composition, 'Child Comp 1').parent.name, 'Parent Comp 1');
        checkEqual('Parent of the parent', findLayer(composition, 'Parent Comp 1').parent.name, 'Grandparent Comp 1');
        check('Grandparent', findLayer(composition, 'Grandparent Comp 1').parent === null);
    }

    /* Switches that act on the other layers must stay outside. Inside, they must have no effect. */
    function testComposeSwitches() {
        var composition = createComposition('Switches', 25);
        var cases = [
            { name: 'blendingMode', value: BlendingMode.SCREEN, neutralValue: BlendingMode.NORMAL },
            { name: 'blendingMode', value: BlendingMode.STENCIL_ALPHA, neutralValue: BlendingMode.NORMAL },
            { name: 'preserveTransparency', value: true, neutralValue: false },
            { name: 'guideLayer', value: true, neutralValue: false },
            { name: 'enabled', value: false, neutralValue: true },
            { name: 'solo', value: true, neutralValue: false }
        ];
        var layers = [createSolid(composition, 'Switch None', 0, 50)];
        var outerLayer;
        var i;
        var j;

        for (i = 0; i < cases.length; i++) {
            layers.push(createSolid(composition, 'Switch ' + i, 0, 50));
            layers[i + 1][cases[i].name] = cases[i].value;
        }
        checkNoReport(compose(composition, layers));

        for (i = 0; i < layers.length; i++) {
            var name = i === 0 ? 'Switch None' : 'Switch ' + (i - 1);
            var changedSwitch = i === 0 ? { name: '' } : cases[i - 1];
            outerLayer = findLayer(composition, name + ' Comp 1');

            for (j = 0; j < cases.length; j++) {
                /* Two cases use the same switch. */
                var expectedValue = cases[j].name === changedSwitch.name ? changedSwitch.value : cases[j].neutralValue;
                checkEqual(name + ', outside, ' + cases[j].name, outerLayer[cases[j].name], expectedValue);
                checkEqual(name + ', inside, ' + cases[j].name, outerLayer.source.layer(1)[cases[j].name], cases[j].neutralValue);
            }
        }
    }

    /* After Effects turns on Solo for new layers when another layer is soloed. A composed layer that
       was hidden by this must stay hidden, whatever its type. */
    function testComposeUnderSolo() {
        var composition = createComposition('Under Solo', 25);
        var layers = [
            createSolid(composition, 'Quiet Solid', 0, 50),
            composition.layers.addText('Quiet Text'),
            composition.layers.addNull(),
            composition.layers.addCamera('Quiet Camera', [960, 540])
        ];
        var soloLayer = createSolid(composition, 'Loud', 0, 50);
        var i;

        for (i = 0; i < layers.length; i++) layers[i].name = 'Quiet ' + i;
        soloLayer.solo = true;
        compose(composition, layers);

        for (i = 0; i < layers.length; i++) check('Layer ' + i, !findLayer(composition, 'Quiet ' + i + ' Comp 1').solo);
        check('Soloed layer', soloLayer.solo);
    }

    /* A track matte is hidden in its composition, but must be visible inside its own. */
    function testComposeMatteAlone() {
        var composition = createComposition('Matte Alone', 25);
        var fillLayer = createSolid(composition, 'Alone Fill', 0, 50);
        var matteLayer = createSolid(composition, 'Alone Matte', 0, 50);
        setMatte(fillLayer, matteLayer);
        matteLayer.enabled = false;

        checkNoReport(compose(composition, [matteLayer]));
        var outerLayer = findLayer(composition, 'Alone Matte Comp 1');
        check('Hidden outside', !outerLayer.enabled);
        check('Visible inside', outerLayer.source.layer(1).enabled);
        check('Fill has a matte', fillLayer.hasTrackMatte);
        checkEqual('Directly above the fill', outerLayer.index, fillLayer.index - 1);
    }

    /* After Effects links the children of a composed layer to the new layer. */
    function testComposeParent() {
        var composition = createComposition('Parent', 25);
        var parentLayer = createSolid(composition, 'Holder', 0, 50);
        var childLayer = createSolid(composition, 'Held', 0, 50);
        parentLayer.transform.position.setValue([500, 300]);
        childLayer.parent = parentLayer;
        var corner = getCorner(composition, childLayer, 10);

        compose(composition, [parentLayer]);
        check('Child is linked', childLayer.parent !== null && childLayer.parent.name === 'Holder Comp 1');
        checkPoint('Child stays in place', getCorner(composition, childLayer, 10), corner);
    }

    /* The motion of a composed layer no longer reaches its children, but at the current time they must
       stay where they are. */
    function testComposeMovingParent() {
        var composition = createComposition('Moving Parent', 25);
        var parentLayer = createSolid(composition, 'Carrier', 0, 50);
        var children = [createSolid(composition, 'Carried', 0, 50), createSolid(composition, 'Carried Locked', 0, 50)];
        var corners = [];
        var i;

        parentLayer.transform.position.setValueAtTime(0, [500, 300]);
        parentLayer.transform.position.setValueAtTime(50 * frameDuration, [1000, 600]);
        parentLayer.transform.rotation.setValue(20);
        composition.time = 0;
        for (i = 0; i < children.length; i++) {
            children[i].parent = parentLayer;
            corners.push(getCorner(composition, children[i], 30));
        }
        children[1].locked = true;

        composition.time = 30 * frameDuration;
        checkEqual('Reported layers', compose(composition, [parentLayer]).parentNames.join(', '), 'Carrier');
        checkFrames('Current time', composition.time, 30);
        for (i = 0; i < children.length; i++) {
            checkEqual(children[i].name + ', parent', children[i].parent.name, 'Carrier Comp 1');
            checkPoint(children[i].name + ', position', getCorner(composition, children[i], 30), corners[i]);
        }
        check('Lock', !children[0].locked && children[1].locked);
    }

    /* A track matte inside the new composition must keep its timing, even when it is locked. */
    function testComposeMatte(name, isMatteSelected, isMatteLocked) {
        var composition = createComposition(name, 25);
        var fillLayer = createSolid(composition, name + ' Fill', 10, 40);
        var matteLayer = createSolid(composition, name + ' Matte', 5, 45);
        createSolid(composition, name + ' Top', 0, 100);

        setMatte(fillLayer, matteLayer);
        selectLayers(composition, isMatteSelected ? [matteLayer, fillLayer] : [fillLayer]);
        matteLayer.locked = isMatteLocked;
        layero.compose(composition);

        var outerLayer = findLayer(composition, name + ' Fill Comp 1');
        var newComposition = outerLayer.source;
        checkSpan('New layer', outerLayer, 10, 40);
        checkFrames('Duration', newComposition.duration, 30);
        checkSpan('Fill', findLayer(newComposition, name + ' Fill'), 0, 30);
        for (var i = 1; i <= newComposition.numLayers; i++) {
            var innerLayer = newComposition.layer(i);
            if (innerLayer.name === name + ' Fill') continue;
            checkSpan('Matte', innerLayer, -5, 35);
            checkEqual('Matte, lock', innerLayer.locked, isMatteLocked);
        }
        check('Selection', outerLayer.selected && !findLayer(composition, name + ' Top').selected);
        currentResult.note = 'inside: ' + getLayerNames(newComposition).join(', ');
    }

    /* A layer and its track matte can be linked in several ways. Both must look the same afterwards,
       at every frame. They move on their own, and the current time is outside the layer.
       link: 'none', 'same parent', 'matte parent' (only the matte has a parent), 'matte follows' or
       'layer follows' */
    function testComposeMatteLinks(link, isMatteLocked) {
        var composition = createComposition('Links ' + link, 25);
        var parentLayer = createSolid(composition, 'Link Parent', 0, 100);
        var fillLayer = createSolid(composition, 'Link Fill', 10, 40);
        var matteLayer = createSolid(composition, 'Link Matte', 0, 50);
        var frames = [10, 24, 39];
        var fillCorners = [];
        var matteCorners = [];
        var i;

        function animate(layer, firstPosition, lastPosition) {
            layer.transform.position.setValueAtTime(0, firstPosition);
            layer.transform.position.setValueAtTime(50 * frameDuration, lastPosition);
        }

        animate(parentLayer, [800, 500], [1000, 600]);
        animate(fillLayer, [900, 500], [1000, 400]);
        animate(matteLayer, [950, 450], [850, 550]);
        parentLayer.transform.rotation.setValue(15);
        fillLayer.transform.rotation.setValue(-10);
        composition.time = 5 * frameDuration;
        setMatte(fillLayer, matteLayer);
        if (link === 'same parent') fillLayer.parent = parentLayer;
        if (link === 'same parent' || link === 'matte parent') matteLayer.parent = parentLayer;
        if (link === 'matte follows') matteLayer.parent = fillLayer;
        if (link === 'layer follows') fillLayer.parent = matteLayer;
        for (i = 0; i < frames.length; i++) {
            fillCorners.push(getCorner(composition, fillLayer, frames[i]));
            matteCorners.push(getCorner(composition, matteLayer, frames[i]));
        }

        composition.time = 0;
        matteLayer.locked = isMatteLocked;
        var report = compose(composition, [fillLayer]);
        checkEqual('Displaced layers', report.displacedNames.join(', '), '');
        checkEqual('Detached layers', report.detachedNames.join(', '), link === 'matte parent' ? 'Link Fill' : '');
        checkEqual('Moving parents', report.parentNames.join(', '), '');
        checkEqual('Cropped layers', report.croppedNames.join(', '), '');
        checkFrames('Current time', composition.time, 0);

        var outerLayer = findLayer(composition, 'Link Fill Comp 1');
        var newComposition = outerLayer.source;
        for (i = 0; i < frames.length; i++) {
            checkPoint('Layer at frame ' + frames[i], getCorner(composition, outerLayer, frames[i], 'Link Fill'), fillCorners[i]);
            /* A matte that lost its parent is only in the same place at the first frame. */
            if (link === 'matte parent' && i > 0) continue;
            checkPoint('Matte at frame ' + frames[i], getCorner(composition, outerLayer, frames[i], 'Link Matte'), matteCorners[i]);
        }

        checkEqual('Number of layers inside', newComposition.numLayers, 2);
        check('Matte inside', findLayer(newComposition, 'Link Fill').hasTrackMatte);
        checkEqual('Matte, lock', findLayer(newComposition, 'Link Matte').locked, isMatteLocked);
        currentResult.note = 'the original matte ' + (composition.numLayers > 2 ? 'stays' : 'is gone');
    }

    /* A layer can be completely before or after its composition. No current time shows it, so nothing
       is reported, but its links must still be kept. */
    function testComposeUnseenLinks(startFrame, endFrame) {
        var composition = createComposition('Unseen', 25);
        var parentLayer = createSolid(composition, 'Unseen Parent', 0, 50);
        var childLayer = createSolid(composition, 'Unseen Child', startFrame, endFrame);
        var fillLayer = createSolid(composition, 'Unseen Fill', startFrame, endFrame);
        var matteLayer = createSolid(composition, 'Unseen Matte', startFrame, endFrame);
        childLayer.parent = parentLayer;
        setMatte(fillLayer, matteLayer);
        matteLayer.parent = fillLayer;
        parentLayer.transform.position.setValueAtTime(0, [960, 540]);
        parentLayer.transform.position.setValueAtTime(20 * frameDuration, [5000, 540]);
        composition.time = 20 * frameDuration;

        checkNoReport(compose(composition, [childLayer, fillLayer]));
        checkFrames('Current time', composition.time, 20);
        checkComposed('Child', composition, findLayer(composition, 'Unseen Child Comp 1').index, 'Unseen Child Comp 1',
            { start: startFrame, end: endFrame });
        checkEqual('Parent of the child', findLayer(composition, 'Unseen Child Comp 1').parent.name, 'Unseen Parent');

        var innerMatte = findLayer(findLayer(composition, 'Unseen Fill Comp 1').source, 'Unseen Matte');
        check('Parent of the matte', innerMatte.parent !== null && innerMatte.parent.name === 'Unseen Fill');
    }

    /* A matte that does not share the parent of its layer moves differently afterwards, so the
       layer is reported. A matte that shares the parent, or follows the layer itself, is not. */
    function testComposeReportedMattes() {
        var composition = createComposition('Reported', 25);
        var parentLayer = createSolid(composition, 'Reported Parent', 0, 50);
        var names = ['Loose', 'Shared', 'Plain', 'Linked'];
        var fills = [];
        var mattes = [];

        for (var i = 0; i < names.length; i++) {
            fills.push(createSolid(composition, names[i], 0, 50));
            mattes.push(createSolid(composition, names[i] + ' Matte', 0, 50));
            setMatte(fills[i], mattes[i]);
            if (names[i] !== 'Plain') fills[i].parent = parentLayer;
        }
        mattes[1].parent = parentLayer;
        mattes[3].parent = fills[3];

        checkEqual('Reported layers', compose(composition, fills).matteNames.join(', '), 'Loose');
    }

    /* Composing one of the layers that share a track matte must leave the matte of the other as it
       is, even if this matte follows the composed layer. */
    function testComposeSharedMatte() {
        if (!hasFreeMattes()) {
            currentResult.note = 'not possible in this version';
            return;
        }
        var composition = createComposition('Shared Matte', 25);
        var otherFill = createSolid(composition, 'Share Other', 0, 50);
        var composedFill = createSolid(composition, 'Share Composed', 0, 50);
        var matteLayer = createSolid(composition, 'Share Matte', 0, 50);
        composedFill.transform.position.setValue([700, 400]);
        composedFill.transform.rotation.setValue(20);
        setMatte(otherFill, matteLayer);
        setMatte(composedFill, matteLayer);
        matteLayer.parent = composedFill;
        var corner = getCorner(composition, matteLayer, 10);

        checkNoReport(compose(composition, [composedFill]));
        check('Other layer has a matte', otherFill.hasTrackMatte);
        checkEqual('Matte', otherFill.trackMatteLayer.name, 'Share Matte');
        checkPoint('Position of the matte', getCorner(composition, matteLayer, 10), corner);
        checkEqual('Parent of the matte', matteLayer.parent.name, 'Share Composed Comp 1');
    }

    /* A shared matte keeps its own moving parent, and with it its place at every frame. */
    function testComposeSharedMatteParent() {
        if (!hasFreeMattes()) {
            currentResult.note = 'not possible in this version';
            return;
        }
        var composition = createComposition('Shared Matte Parent', 25);
        var parentLayer = createSolid(composition, 'Common Parent', 0, 50);
        var otherFill = createSolid(composition, 'Common Other', 0, 50);
        var composedFill = createSolid(composition, 'Common Composed', 0, 50);
        var matteLayer = createSolid(composition, 'Common Matte', 0, 50);
        var frames = [0, 20, 45];
        var corners = [];
        var i;

        parentLayer.transform.position.setValueAtTime(0, [800, 500]);
        parentLayer.transform.position.setValueAtTime(50 * frameDuration, [1000, 600]);
        parentLayer.transform.rotation.setValue(15);
        setMatte(otherFill, matteLayer);
        setMatte(composedFill, matteLayer);
        matteLayer.parent = parentLayer;
        for (i = 0; i < frames.length; i++) corners.push(getCorner(composition, matteLayer, frames[i]));

        composition.time = 30 * frameDuration;
        var report = compose(composition, [composedFill]);
        checkEqual('Displaced layers', report.displacedNames.join(', '), '');
        check('Other layer has a matte', otherFill.hasTrackMatte);
        checkEqual('Parent of the matte', matteLayer.parent.name, 'Common Parent');
        for (i = 0; i < frames.length; i++) checkPoint('Matte at frame ' + frames[i], getCorner(composition, matteLayer, frames[i]), corners[i]);
    }

    /* Other layers can be linked to a track matte. They must keep following what the matte follows, at
       every frame, although the matte is moved or left behind.
       link: 'layer' (the matte follows its layer, which follows a moving parent) or 'parent' (the matte
       has a moving parent of its own) */
    function testComposeMatteChild(link, currentFrame) {
        var composition = createComposition('Matte Child ' + link, 25);
        var parentLayer = createSolid(composition, 'Hang Parent', 0, 100);
        var fillLayer = createSolid(composition, 'Hang Fill', 10, 60);
        var matteLayer = createSolid(composition, 'Hang Matte', 0, 100);
        var childLayer = createSolid(composition, 'Hang Child', 0, 100);
        var frames = [0, 15, 30, 55, 90];
        var corners = [];
        var i;

        composition.time = 0;
        fillLayer.transform.rotation.setValue(20);
        matteLayer.transform.position.setValue([1000, 500]);
        childLayer.transform.position.setValue([1100, 600]);
        setMatte(fillLayer, matteLayer);
        if (link === 'layer') fillLayer.parent = parentLayer;
        matteLayer.parent = (link === 'layer') ? fillLayer : parentLayer;
        childLayer.parent = matteLayer;
        childLayer.locked = true;
        animatePosition(parentLayer, 0, [960, 540], 80, [1200, 640]);
        for (i = 0; i < frames.length; i++) corners.push(getCorner(composition, childLayer, frames[i]));

        composition.time = currentFrame * frameDuration;
        var report = compose(composition, [fillLayer]);
        checkFrames('Current time', composition.time, currentFrame);
        checkEqual('Moving parents', report.parentNames.join(', '), '');
        checkEqual('Displaced layers', report.displacedNames.join(', '), '');
        check('Lock', childLayer.locked);
        for (i = 0; i < frames.length; i++) checkPoint('Child at frame ' + frames[i], getCorner(composition, childLayer, frames[i]), corners[i]);

        var newParentName = (link === 'layer') ? 'Hang Fill Comp 1' : 'Hang Parent';
        if (hasFreeMattes()) {
            checkEqual('Parent of the matte', matteLayer.parent.name, newParentName);
            checkEqual('Parent of the child', childLayer.parent.name, 'Hang Matte');
        } else {
            checkEqual('Parent of the child', childLayer.parent.name, newParentName);
        }
    }

    /* The layer or its track matte moves on its own, and another layer depends on that. This motion can
       be lost, but not without a message, and the other layer must stay in place at the current time.
       kind: 'layer' (the matte follows the moving layer, and the other layer follows the matte),
       'matte' (the other layer follows the moving matte) or 'chain' (the layer follows its moving matte,
       and the other layer follows the layer) */
    function testComposeMovingMatte(kind) {
        var composition = createComposition('Moving Matte ' + kind, 25);
        var fillLayer = createSolid(composition, 'Tow Fill', 0, 100);
        var matteLayer = createSolid(composition, 'Tow Matte', 0, 100);
        var childLayer = createSolid(composition, 'Tow Child', 0, 100);

        composition.time = 0;
        setMatte(fillLayer, matteLayer);
        if (kind === 'layer') matteLayer.parent = fillLayer;
        if (kind === 'chain') fillLayer.parent = matteLayer;
        childLayer.parent = (kind === 'chain') ? fillLayer : matteLayer;
        animatePosition((kind === 'layer') ? fillLayer : matteLayer, 0, [800, 500], 80, [1100, 640]);
        var corner = getCorner(composition, childLayer, 30);
        var lastCorner = getCorner(composition, childLayer, 70);

        composition.time = 30 * frameDuration;
        var report = compose(composition, [fillLayer]);
        checkFrames('Current time', composition.time, 30);
        checkEqual('Displaced layers', report.displacedNames.join(', '), '');
        checkPoint('Position at the current time', getCorner(composition, childLayer, 30), corner);

        /* Since After Effects 23, a moving matte stays, so the other layer can still follow it. */
        if (kind === 'matte' && hasFreeMattes()) {
            checkEqual('Moving parents', report.parentNames.join(', '), '');
            checkPoint('Position at a later time', getCorner(composition, childLayer, 70), lastCorner);
        } else {
            checkEqual('Moving parents', report.parentNames.join(', '), kind === 'matte' ? 'Tow Matte' : 'Tow Fill');
        }
    }

    /* A track matte and the layers that are linked to it must stay in place at the current time, even when
       the composed layer moves and is not shown at this time. */
    function testComposeHiddenMove() {
        var composition = createComposition('Hidden Move', 25);
        var fillLayer = createSolid(composition, 'Far Fill', 50, 70);
        var matteLayer = createSolid(composition, 'Far Matte', 0, 100);
        var childLayer = createSolid(composition, 'Far Child', 0, 100);

        composition.time = 0;
        setMatte(fillLayer, matteLayer);
        matteLayer.enabled = true;
        matteLayer.parent = fillLayer;
        childLayer.parent = matteLayer;
        animatePosition(fillLayer, 0, [800, 500], 80, [1100, 640]);
        var childCorner = getCorner(composition, childLayer, 20);
        var matteCorner = getCorner(composition, matteLayer, 20);

        composition.time = 20 * frameDuration;
        var report = compose(composition, [fillLayer]);
        checkFrames('Current time', composition.time, 20);
        checkEqual('Moving parents', report.parentNames.join(', '), 'Far Fill');
        checkEqual('Displaced layers', report.displacedNames.join(', '), '');
        checkPoint('Child', getCorner(composition, childLayer, 20), childCorner);
        if (hasFreeMattes()) checkPoint('Matte', getCorner(composition, matteLayer, 20), matteCorner);
    }

    /* A layer cannot keep its shape when it turns under a parent with unequal scale. This is reported even
       when nothing can be seen at the current time. A layer that does not turn keeps its shape. */
    function testComposeUnequalScale() {
        var composition = createComposition('Unequal', 25);
        var wideParent = createSolid(composition, 'Wide Parent', 0, 100);
        var turningLayer = createSolid(composition, 'Wide Turning', 0, 100);
        var plainLayer = createSolid(composition, 'Wide Plain', 0, 100);
        var frames = [0, 30, 80];
        var corners = [];
        var i;

        composition.time = 0;
        turningLayer.parent = wideParent;
        plainLayer.parent = wideParent;
        turningLayer.transform.rotation.setValueAtTime(0, 0);
        turningLayer.transform.rotation.setValueAtTime(80 * frameDuration, 80);
        animatePosition(plainLayer, 0, [100, 50], 80, [300, 90]);
        wideParent.transform.scale.setValue([200, 100]);
        for (i = 0; i < frames.length; i++) corners.push(getCorner(composition, plainLayer, frames[i]));

        composition.time = 0;
        checkEqual('Displaced layers', compose(composition, [turningLayer, plainLayer]).displacedNames.join(', '), 'Wide Turning');
        for (i = 0; i < frames.length; i++) {
            checkPoint('Position at frame ' + frames[i], getCorner(composition, findLayer(composition, 'Wide Plain Comp 1'), frames[i]), corners[i]);
        }
    }

    /* The layers that are linked to a composed one can be out of place as well, for the same reasons. */
    function testComposeDisplacedChildren() {
        var composition = createComposition('Displaced Children', 25);
        var layer = createSolid(composition, 'Lead', 0, 100);
        var names = ['Lead Plain', 'Lead Turned', 'Lead Fixed', 'Lead Offset'];
        var children = [];

        for (var i = 0; i < names.length; i++) {
            children.push(createSolid(composition, names[i], 0, 100));
            children[i].parent = layer;
        }
        children[1].transform.rotation.setValue(45);
        children[2].transform.position.expression = '[150, 80]';
        children[3].transform.position.expression = 'value';
        layer.transform.scale.setValue([200, 100]);
        layer.transform.position.setValue([700, 400]);

        checkEqual('Displaced layers', compose(composition, [layer]).displacedNames.sort().join(', '), 'Lead Fixed, Lead Turned');
        checkEqual('Parent', children[0].parent.name, 'Lead Comp 1');
    }

    /* A clip often has another frame rate than its composition. Its links must still be right. */
    function testComposeRateLinks(outerRate, sourceRate) {
        var source = createComposition('Pace Source', sourceRate, 4);
        var composition = createComposition('Pace ' + outerRate, outerRate);
        var parentLayer = createSolid(composition, 'Pace Parent', 0, 90);
        var fillLayer = composition.layers.add(source);
        var matteLayer = createSolid(composition, 'Pace Matte', 0, 90);
        var childLayer = createSolid(composition, 'Pace Child', 0, 90);
        var frames = [11, 30, 47];
        var fillCorners = [];
        var childCorners = [];
        var i;

        composition.time = 0;
        fillLayer.name = 'Pace Fill';
        fillLayer.transform.scale.setValue([20, 20]);
        setSpan(fillLayer, 10, 50);
        setMatte(fillLayer, matteLayer);
        fillLayer.parent = parentLayer;
        matteLayer.parent = fillLayer;
        childLayer.parent = fillLayer;
        animatePosition(parentLayer, 0, [900, 500], 60, [1100, 600]);
        for (i = 0; i < frames.length; i++) {
            childCorners.push(getCorner(composition, childLayer, frames[i]));
            composition.time = frames[i] * frameDuration;
            fillCorners.push(fillLayer.sourcePointToComp([0, 0]));
        }

        composition.time = 70 * frameDuration;
        checkNoReport(compose(composition, [fillLayer]));
        checkFrames('Current time', composition.time, 70);
        var outerLayer = findLayer(composition, 'Pace Fill Comp 1');
        checkNoEmptyFrames('Layer', outerLayer, 'Pace Fill');
        for (i = 0; i < frames.length; i++) {
            checkPoint('Child at frame ' + frames[i], getCorner(composition, childLayer, frames[i]), childCorners[i]);
            outerLayer.source.time = frames[i] * frameDuration - outerLayer.startTime;
            composition.time = frames[i] * frameDuration;
            var innerPoint = findLayer(outerLayer.source, 'Pace Fill').sourcePointToComp([0, 0]);
            checkPoint('Layer at frame ' + frames[i], outerLayer.sourcePointToComp(innerPoint), fillCorners[i]);
        }
    }

    /* A nested composition with collapsed transformations shows its 3D layers in the outer one. */
    function testComposeCollapsed() {
        var source = createComposition('Collapse Source', 25);
        createSolid(source, 'Collapse 3D', 0, 50).threeDLayer = true;
        var flatSource = createComposition('Collapse Flat Source', 25);
        createSolid(flatSource, 'Collapse Flat', 0, 50);
        var composition = createComposition('Collapse', 25);
        var names = ['Collapse On', 'Collapse Off', 'Collapse 2D'];
        var layers = [composition.layers.add(source), composition.layers.add(source), composition.layers.add(flatSource)];

        for (var i = 0; i < names.length; i++) layers[i].name = names[i];
        layers[0].collapseTransformation = true;
        layers[2].collapseTransformation = true;
        composition.layers.addCamera('Collapse Camera', [960, 540]);

        checkEqual('Reported layers', compose(composition, layers).spatialNames.join(', '), 'Collapse On');
        check('Switch inside', findLayer(composition, 'Collapse On Comp 1').source.layer(1).collapseTransformation);
    }

    /* A layer can be displaced several times, when several layers around it are composed. Its name is
       listed once. */
    function testComposeReportedOnce() {
        var composition = createComposition('Once', 25);
        var layers = [createSolid(composition, 'Once Lead', 0, 50), createSolid(composition, 'Once Middle', 0, 50)];
        var childLayer = createSolid(composition, 'Once Child', 0, 50);

        childLayer.transform.rotation.setValue(45);
        childLayer.parent = layers[1];
        layers[1].transform.scale.setValue([200, 100]);
        layers[1].parent = layers[0];
        layers[0].transform.scale.setValue([100, 300]);

        var names = compose(composition, layers).displacedNames;
        var count = 0;
        for (var i = 0; i < names.length; i++) {
            if (names[i] === 'Once Child') count++;
        }
        checkEqual('Number of entries', count, 1);
    }

    /* A visible track matte is also a layer of its own. It is reported when it no longer moves. */
    function testComposeLeftoverMatte() {
        if (!hasFreeMattes()) {
            currentResult.note = 'not possible in this version';
            return;
        }
        var composition = createComposition('Leftover', 25);
        var names = ['Left Visible', 'Left Hidden'];
        var fills = [];
        var mattes = [];

        for (var i = 0; i < names.length; i++) {
            fills.push(createSolid(composition, names[i], 0, 50));
            mattes.push(createSolid(composition, names[i] + ' Matte', 0, 50));
            setMatte(fills[i], mattes[i]);
            mattes[i].parent = fills[i];
            animatePosition(fills[i], 0, [800, 500], 40, [1100, 640]);
        }
        mattes[0].enabled = true;

        checkEqual('Reported layers', compose(composition, fills).parentNames.join(', '), 'Left Visible');
        checkEqual('Parent of the visible matte', mattes[0].parent.name, 'Left Visible Comp 1');
        checkEqual('Parent of the hidden matte', mattes[1].parent.name, 'Left Hidden Comp 1');
    }

    /* An expression can use the parent. It stops working when the parent stays outside, but not when the
       parent is moved into the new composition as well. */
    function testComposeParentExpressions() {
        var composition = createComposition('Parent Expressions', 25);
        var parentLayer = createSolid(composition, 'Use Parent', 0, 100);
        var names = ['Use Lost', 'Use Lost Matte', 'Use Matte', 'Use Layer'];
        var expression = '[parent.transform.position[0] / 10, 50]';
        var fills = [];

        for (var i = 0; i < names.length; i++) {
            var fillLayer = createSolid(composition, names[i], 0, 100);
            var matteLayer = createSolid(composition, names[i] + ' Source', 0, 100);
            setMatte(fillLayer, matteLayer);
            if (i === 0) fillLayer.parent = parentLayer;
            if (i === 1) matteLayer.parent = parentLayer;
            if (i === 2) fillLayer.parent = matteLayer;
            if (i === 3) matteLayer.parent = fillLayer;
            ((i === 0 || i === 2) ? fillLayer : matteLayer).transform.position.expression = expression;
            fills.push(fillLayer);
        }

        checkEqual('Reported layers', compose(composition, fills).dependentNames.sort().join(', '), 'Use Lost, Use Lost Matte');
    }

    /* Before After Effects 23, the track matte is not copied but moved. Its sound must not be lost, even
       when another layer has the same name. */
    function testComposeMovedMatteSound() {
        if (hasFreeMattes()) {
            currentResult.note = 'not possible in this version';
            return;
        }
        var source = createComposition('Sound Source', 25);
        var composition = createComposition('Sound', 25);
        var otherLayer = composition.layers.add(source);
        var fillLayer = createSolid(composition, 'Sound Fill', 0, 50);
        var matteLayer = composition.layers.add(source);
        otherLayer.name = 'Sound Matte';
        matteLayer.name = 'Sound Matte';
        setMatte(fillLayer, matteLayer);

        compose(composition, [fillLayer]);
        check('Sound of the matte', findLayer(findLayer(composition, 'Sound Fill Comp 1').source, 'Sound Matte').audioEnabled);
        check('Sound of the other layer', otherLayer.audioEnabled);
    }

    /* A composition cannot be longer than three hours, not even by one frame. The project must stay as
       it is, also when only one of the layers is too long. */
    function testComposeTooLong() {
        var composition = createComposition('Too Long', 25, 10800);
        var layer = createSolid(composition, 'Endless', 0, 10);
        var shortLayer = createSolid(composition, 'Short', 0, 10);
        layer.inPoint = -frameDuration;
        layer.outPoint = 10800;
        /* After Effects limits the length of a solid, but a stretched one can be longer. */
        if (layer.outPoint - layer.inPoint < 10800 + frameDuration / 2) layer.stretch = 150;
        if (layer.outPoint - layer.inPoint < 10800 + frameDuration / 2) {
            currentResult.note = 'such a long layer is not possible here';
            return;
        }

        var itemCount = app.project.numItems;
        var message = '';
        try {
            compose(composition, [shortLayer, layer]);
        } catch (error) {
            message = error.message;
        }
        check('Message names the layer', message.indexOf('Endless') !== -1, message);
        check('Message names the limit', message.indexOf('three hours') !== -1, message);
        checkEqual('Number of items', app.project.numItems, itemCount);
        checkEqual('Number of layers', composition.numLayers, 2);
        check('Short layer', !(composition.layer(1).source instanceof CompItem));
    }

    /* Exactly three hours are still allowed. */
    function testComposeLongest() {
        var composition = createComposition('Longest', 25, 10800);
        compose(composition, [createSolid(composition, 'Three Hours', 0, 270000)]);
        checkComposed('Three hours', composition, 1, 'Three Hours Comp 1', { start: 0, end: 270000 });
    }

    /* The motion of a composed layer no longer reaches its children, so such layers are reported. */
    function testComposeReportedParents() {
        var composition = createComposition('Reported Parents', 25);
        var names = ['Moving', 'Expression', 'Still', 'Fading', 'Alone'];
        var layers = [];
        var i;

        for (i = 0; i < names.length; i++) {
            layers.push(createSolid(composition, names[i], 0, 50));
            if (names[i] === 'Alone') continue;

            var childLayer = createSolid(composition, names[i] + ' Child', 0, 50);
            childLayer.parent = layers[i];
            childLayer.moveToEnd();
        }
        findLayer(composition, 'Moving Child').moveToEnd();
        layers[0].transform.rotation.setValueAtTime(0, 0);
        layers[0].transform.rotation.setValueAtTime(1, 90);
        layers[1].transform.position.expression = '[time * 100, 0]';
        layers[3].transform.opacity.setValueAtTime(0, 0);
        layers[3].transform.opacity.setValueAtTime(1, 100);
        layers[4].transform.rotation.setValueAtTime(0, 0);
        layers[4].transform.rotation.setValueAtTime(1, 90);

        checkEqual('Reported layers', compose(composition, layers).parentNames.sort().join(', '), 'Expression, Moving');
    }

    /* Layers that work together with other layers are reported when they are separated. */
    function testComposeReportedSeparation() {
        var composition = createComposition('Separated', 25);
        var spatialLayer = createSolid(composition, 'Sep 3D', 0, 50);
        var flatLayer = createSolid(composition, 'Sep Flat', 0, 50);
        var adjustmentLayer = createSolid(composition, 'Sep Adjustment', 0, 50);
        spatialLayer.threeDLayer = true;
        adjustmentLayer.adjustmentLayer = true;

        var report = compose(composition, [spatialLayer, flatLayer]);
        checkEqual('3D without camera', report.spatialNames.join(', '), '');
        checkEqual('Flat layers', report.isolatedNames.concat(report.detachedNames).join(', '), '');

        spatialLayer = createSolid(composition, 'Sep 3D', 0, 50);
        spatialLayer.threeDLayer = true;
        var cameraLayer = composition.layers.addCamera('Sep Camera', [960, 540]);
        cameraLayer.moveToEnd();
        var nullLayer = composition.layers.addNull();
        nullLayer.threeDLayer = true;
        report = compose(composition, [cameraLayer, spatialLayer, adjustmentLayer, nullLayer]);
        checkEqual('3D with camera', report.spatialNames.join(', '), 'Sep 3D');
        checkEqual('Adjustment and camera', report.isolatedNames.sort().join(', '), 'Sep Adjustment, Sep Camera');

        /* Hidden layers did not affect the others before either. */
        adjustmentLayer = createSolid(composition, 'Sep Hidden', 0, 50);
        adjustmentLayer.adjustmentLayer = true;
        adjustmentLayer.enabled = false;
        spatialLayer = createSolid(composition, 'Sep 3D', 0, 50);
        spatialLayer.threeDLayer = true;
        composition.layers.addLight('Sep Light', [960, 540]).enabled = false;
        checkNoReport(compose(composition, [adjustmentLayer, spatialLayer]));
    }

    /* The place of a layer is lost when an expression ignores the removed parent, or when the
       parent distorts the layer. Only such layers are reported. */
    function testComposeReportedDisplacement() {
        var composition = createComposition('Displaced', 25);
        if (!createSolid(composition, 'Disp Probe', 0, 50).sourcePointToComp) {
            currentResult.note = 'positions cannot be measured in this version';
            return;
        }

        var movedParent = createSolid(composition, 'Disp Moved', 0, 50);
        var wideParent = createSolid(composition, 'Disp Wide', 0, 50);
        var expressionLayer = createSolid(composition, 'Disp Expression', 0, 50);
        var distortedLayer = createSolid(composition, 'Disp Distorted', 0, 50);
        var plainLayer = createSolid(composition, 'Disp Plain', 0, 50);
        var lowParent = createSolid(composition, 'Disp Low', 0, 50);
        var verticalLayer = createSolid(composition, 'Disp Vertical', 0, 50);

        lowParent.transform.anchorPoint.setValue([0, 0]);
        lowParent.transform.position.setValue([0, 0]);
        verticalLayer.parent = lowParent;
        lowParent.transform.position.setValue([0, 200]);
        verticalLayer.transform.position.expression = '[200, 100]';

        /* Here only the track matte is out of place. */
        var fillLayer = createSolid(composition, 'Disp Fill', 0, 50);
        var matteLayer = createSolid(composition, 'Disp Matte', 0, 50);
        setMatte(fillLayer, matteLayer);
        matteLayer.parent = movedParent;
        matteLayer.transform.position.expression = '[200, 100]';
        expressionLayer.parent = movedParent;
        plainLayer.parent = movedParent;
        distortedLayer.transform.rotation.setValue(45);
        distortedLayer.parent = wideParent;
        movedParent.transform.position.setValue([600, 300]);
        movedParent.transform.rotation.setValue(30);
        wideParent.transform.scale.setValue([300, 100]);
        expressionLayer.transform.position.expression = '[200, 100]';

        /* The link between a layer and its track matte is made again inside the new composition, so an
           expression works there as before. */
        var faithfulLayer = createSolid(composition, 'Disp Faithful', 0, 50);
        var faithfulMatte = createSolid(composition, 'Disp Faithful Matte', 0, 50);
        faithfulLayer.parent = faithfulMatte;
        faithfulMatte.transform.position.setValue([600, 300]);
        faithfulLayer.transform.position.expression = '[200, 100]';
        setMatte(faithfulLayer, faithfulMatte);

        var report = compose(composition, [expressionLayer, distortedLayer, plainLayer, verticalLayer, fillLayer, faithfulLayer]);
        checkEqual('Reported layers', report.displacedNames.sort().join(', '), 'Disp Distorted, Disp Expression, Disp Fill, Disp Vertical');
    }

    /* A new composition cuts off what is outside the frame. That shows only when a parent moves these
       parts into the frame, at any time, and when the layer is never completely inside. */
    function testComposeReportedCropping() {
        var composition = createComposition('Cropped', 25);
        if (!createSolid(composition, 'Crop Probe', 0, 50).sourcePointToComp) {
            currentResult.note = 'positions cannot be measured in this version';
            return;
        }

        var parents = {};
        var motions = { still: [0, 0], right: [440, 0], left: [-440, 0], down: [0, 300], up: [0, -300] };
        var wide = [1500, 100];
        var tall = [100, 2000];
        var cases = [
            { name: 'Crop Wide Right', motion: 'right', position: [960, 540], scale: wide, isCropped: true },
            { name: 'Crop Wide Left', motion: 'left', position: [960, 540], scale: wide, isCropped: true },
            { name: 'Crop Tall Down', motion: 'down', position: [960, 540], scale: tall, isCropped: true },
            { name: 'Crop Tall Up', motion: 'up', position: [960, 540], scale: tall, isCropped: true },
            { name: 'Crop Linked', motion: 'linked', position: [960, 540], scale: wide, isCropped: true },
            /* These layers move on their own as well. Only the parent of the first one shows a part that
               is outside the frame of the new composition. */
            { name: 'Crop Enter Right', motion: 'right', position: [2300, 540], lastPosition: [1400, 540], isCropped: true },
            { name: 'Crop Enter Left', motion: 'right', position: [-600, 540], lastPosition: [300, 540], isCropped: false },

            { name: 'Crop Wide Up', motion: 'up', position: [960, 540], scale: wide, isCropped: false },
            { name: 'Crop Full', motion: 'right', position: [960, 540], scale: [960, 1080], isCropped: false },
            { name: 'Crop Small', motion: 'right', position: [960, 540], isCropped: false },
            { name: 'Crop Still', motion: 'still', position: [960, 540], scale: wide, isCropped: false },
            { name: 'Crop Free', motion: '', position: [960, 540], scale: wide, isCropped: false }
        ];
        var layers = [];
        var croppedNames = [];
        var name;
        var i;

        composition.time = 0;
        for (name in motions) parents[name] = createSolid(composition, 'Crop Parent ' + name, 0, 50);
        parents.linked = createSolid(composition, 'Crop Parent linked', 0, 50);
        parents.linked.parent = parents.right;

        for (i = 0; i < cases.length; i++) {
            layers.push(createSolid(composition, cases[i].name, 0, 50));
            layers[i].transform.position.setValue(cases[i].position);
            if (cases[i].lastPosition) animatePosition(layers[i], 0, cases[i].position, 25, cases[i].lastPosition);
            if (cases[i].scale) layers[i].transform.scale.setValue(cases[i].scale);
            if (cases[i].motion) layers[i].parent = parents[cases[i].motion];
            if (cases[i].isCropped) croppedNames.push(cases[i].name);
        }
        for (name in motions) {
            if (name === 'still') continue;
            animatePosition(parents[name], 0, [960, 540], 25, [960 + motions[name][0], 540 + motions[name][1]]);
        }

        composition.time = 40 * frameDuration;
        var report = compose(composition, layers);
        checkEqual('Reported layers', report.croppedNames.sort().join(', '), croppedNames.sort().join(', '));
        checkEqual('Displaced layers', report.displacedNames.join(', '), '');
        checkEqual('Less sharp layers', report.enlargedNames.join(', '), '');
    }

    /* A part of these layers is outside the frame at the current time, but not at every time. They are
       separated from their parent when they are completely inside, so nothing is cut off. */
    function testComposeAvoidedCropping() {
        var composition = createComposition('Avoided', 25);
        var parentLayer = createSolid(composition, 'Avoid Parent', 0, 50);
        var positions = [[90, 540], [960, 40], [-3000, 540]];
        var layers = [];
        var corners = [];
        var i;

        composition.time = 0;
        for (i = 0; i < positions.length; i++) {
            layers.push(createSolid(composition, 'Avoid ' + i, 0, 50));
            layers[i].transform.position.setValue(positions[i]);
        }
        /* The bounds of a text do not start at zero. Five pixels of this one are outside. */
        var textLayer = composition.layers.addText('Avoid Text');
        var bounds = textLayer.sourceRectAtTime(0, true);
        textLayer.name = 'Avoid ' + i;
        textLayer.transform.position.setValue([-5 - bounds.left, 700]);
        layers.push(textLayer);

        for (i = 0; i < layers.length; i++) layers[i].parent = parentLayer;
        animatePosition(parentLayer, 0, [960, 540], 20, [1400, 840]);
        parentLayer.transform.position.setValueAtTime(40 * frameDuration, [4900, 540]);
        for (i = 0; i < layers.length; i++) corners.push(getCorner(composition, layers[i], 30));

        composition.time = 0;
        checkNoReport(compose(composition, layers));
        for (i = 0; i < layers.length; i++) {
            var outerLayer = findLayer(composition, 'Avoid ' + i + ' Comp 1');
            checkInsideFrame('Layer ' + i, outerLayer);
            checkPoint('Position of layer ' + i, getCorner(composition, outerLayer, 30), corners[i]);
        }
    }

    /* Inside a new composition, time starts at zero. Only layers with a different result are reported. */
    function testComposeReportedDependence() {
        var composition = createComposition('Dependent', 25);
        var parentLayer = createSolid(composition, 'Dep Parent', 0, 100);
        var cases = [
            { name: 'Dep Time', expression: '[time * 200, 540]', isReported: true },
            { name: 'Dep Time At Zero', expression: '[time * 200, 540]', startsAtZero: true, isReported: false },
            { name: 'Dep Layer Time', expression: '[(time - inPoint) * 200, 540]', isReported: false },
            { name: 'Dep Value', expression: 'value', isReported: false },
            { name: 'Dep Linked', expression: 'value + [10, 0]', isLinked: true, isReported: false },
            { name: 'Dep Loop', expression: 'loopOut()', isAnimated: true, isReported: false }
        ];
        var layers = [];
        var reportedNames = [];
        var i;

        for (i = 0; i < cases.length; i++) {
            var startFrame = cases[i].startsAtZero ? 0 : 50;
            layers.push(createSolid(composition, cases[i].name, startFrame, startFrame + 50));
            if (cases[i].isAnimated) animatePosition(layers[i], startFrame, [800, 540], startFrame + 10, [900, 540]);
            if (cases[i].isLinked) layers[i].parent = parentLayer;
            if (cases[i].expression) layers[i].transform.position.expression = cases[i].expression;
            if (cases[i].isReported) reportedNames.push(cases[i].name);
        }
        var textLayer = composition.layers.addText('0');
        textLayer.name = 'Dep Text';
        setSpan(textLayer, 50, 100);
        textLayer.property('ADBE Text Properties').property('ADBE Text Document').expression = 'Math.floor(time)';
        layers.push(textLayer);
        reportedNames.push('Dep Text');

        composition.time = 60 * frameDuration;
        var report = compose(composition, layers);
        checkEqual('Reported layers', report.dependentNames.sort().join(', '), reportedNames.sort().join(', '));
        checkEqual('Displaced layers', report.displacedNames.join(', '), '');
    }

    /* An effect can refer to another layer, above or below its own one, or to its own layer. After Effects
       copies the other layer into the new composition. This copy must keep its timing, but must not be
       seen or heard a second time. The composed layer is reported exactly when its reference is lost. */
    function testComposeEffectReference() {
        var source = createComposition('Reference Source', 25);
        var composition = createComposition('Reference', 25);
        var names = ['Ref Below', 'Ref To Below', 'Ref To Above', 'Ref To Itself', 'Ref Above'];
        var targetNames = { 'Ref To Below': 'Ref Below', 'Ref To Above': 'Ref Above', 'Ref To Itself': 'Ref To Itself' };
        var layers = [];
        var lostNames = [];
        var notes = [];
        var i;

        for (i = 0; i < 4; i++) layers.push(createSolid(composition, names[i], 10, 40));
        setSpan(layers[0], 0, 50);
        /* The layer of a composition can have sound. */
        var upperLayer = composition.layers.add(source);
        upperLayer.name = names[4];
        setSpan(upperLayer, 0, 50);

        layers = layers.slice(1);
        for (i = 0; i < layers.length; i++) {
            var targetIndex = findLayer(composition, targetNames[layers[i].name]).index;
            setReference(layers[i], targetIndex);
            checkEqual(layers[i].name + ', setting', getReference(layers[i]).value, targetIndex);
        }
        checkEqual('Type of the setting', getReference(layers[0]).propertyValueType, PropertyValueType.LAYER_INDEX);

        var report = compose(composition, layers);
        checkEqual('Number of layers', composition.numLayers, names.length);
        check('Original layers', findLayer(composition, 'Ref Below').enabled && findLayer(composition, 'Ref Above').enabled);

        for (i = 1; i <= 3; i++) {
            var newComposition = findLayer(composition, names[i] + ' Comp 1').source;
            var innerLayer = findLayer(newComposition, names[i]);
            var index = getReference(innerLayer).value;
            var newName = (index > 0 && index <= newComposition.numLayers) ? newComposition.layer(index).name : '';
            if (newName !== targetNames[names[i]]) lostNames.push(names[i]);
            notes.push(names[i] + ' = ' + (newName || 'nothing'));

            check(names[i] + ', visible', innerLayer.enabled);
            checkSpan(names[i], innerLayer, 0, 30);
            for (var j = 1; j <= newComposition.numLayers; j++) {
                var otherLayer = newComposition.layer(j);
                if (otherLayer.index === innerLayer.index) continue;
                check(names[i] + ', copy is hidden', !otherLayer.enabled);
                check(names[i] + ', copy is muted', !otherLayer.hasAudio || !otherLayer.audioEnabled);
                checkSpan(names[i] + ', copy', otherLayer, -10, 40);
            }
        }
        checkEqual('Reported layers', report.dependentNames.sort().join(', '), lostNames.sort().join(', '));
        currentResult.note = notes.join(', ');
    }

    /* A copied layer can have the name of the composed one, such as after Duplicate. The composed layer
       must still be the visible one, and keep its comment. */
    function testComposeTwin() {
        var composition = createComposition('Twin', 25);
        var layer = createSolid(composition, 'Same Name', 0, 50);
        var twinLayer = createSolid(composition, 'Same Name', 0, 50);
        layer.comment = 'A comment';
        setReference(layer, twinLayer.index);

        compose(composition, [layer]);
        var newComposition = findLayer(composition, 'Same Name Comp 1').source;
        var visibleCount = 0;
        for (var i = 1; i <= newComposition.numLayers; i++) {
            var innerLayer = newComposition.layer(i);
            if (!innerLayer.enabled) continue;
            visibleCount++;
            checkEqual('Effects of the visible layer', innerLayer.property('ADBE Effect Parade').numProperties, 1);
            checkEqual('Comment', innerLayer.comment, 'A comment');
        }
        checkEqual('Visible layers', visibleCount, 1);
        check('Original layer', twinLayer.enabled);
    }

    /* A track matte can be visible and soloed. Inside the new composition, Solo would hide the composed
       layer. A copy of the matte must not be seen, because its original still is. */
    function testComposeVisibleMatte() {
        var composition = createComposition('Visible Matte', 25);
        var fillLayer = createSolid(composition, 'Seen Fill', 0, 50);
        var matteLayer = createSolid(composition, 'Seen Matte', 0, 50);
        setMatte(fillLayer, matteLayer);
        matteLayer.enabled = true;
        matteLayer.solo = true;

        compose(composition, [fillLayer]);
        var newComposition = findLayer(composition, 'Seen Fill Comp 1').source;
        var innerMatte = findLayer(newComposition, 'Seen Matte');
        check('Fill has a matte', findLayer(newComposition, 'Seen Fill').hasTrackMatte);
        check('Fill is visible', findLayer(newComposition, 'Seen Fill').enabled);
        check('Matte is not soloed', !innerMatte.solo);
        if (hasFreeMattes()) {
            check('Copy is hidden', !innerMatte.enabled);
            check('Original matte', matteLayer.enabled && matteLayer.solo);
        }
    }

    /* The layers that a composed one needs run on the time of the new composition as well. */
    function testComposeReportedSources() {
        var composition = createComposition('Sources', 25);
        var names = ['Src Moving Matte', 'Src Still Matte', 'Src Moving Effect'];
        var layers = [];
        var i;

        for (i = 0; i < 2; i++) {
            layers.push(createSolid(composition, names[i], 50, 100));
            var matteLayer = createSolid(composition, names[i] + ' Source', 0, 100);
            matteLayer.transform.position.expression = (i === 0) ? '[time * 200, 540]' : 'value';
            setMatte(layers[i], matteLayer);
        }

        layers.push(createSolid(composition, names[2], 50, 100));
        var effectSource = createSolid(composition, names[2] + ' Source', 0, 100);
        effectSource.property('ADBE Effect Parade').addProperty('ADBE Slider Control').property(1).expression = 'time * 100';
        setReference(layers[2], effectSource.index);

        composition.time = 60 * frameDuration;
        checkEqual('Reported layers', compose(composition, layers).dependentNames.sort().join(', '), 'Src Moving Effect, Src Moving Matte');
    }

    /* The place of these layers cannot simply be calculated from one position value: the parent has
       separate dimensions, or it turns along its path. */
    function testComposeSpecialParent(kind) {
        var composition = createComposition('Special ' + kind, 25);
        var parentLayer = createSolid(composition, 'Special Parent', 0, 50);
        var childLayer = createSolid(composition, 'Special Child', 0, 50);
        var frames = [2, 12, 24, 40];
        var corners = [];
        var i;

        childLayer.transform.position.setValue([1060, 540]);
        childLayer.parent = parentLayer;
        if (kind === 'separate') {
            parentLayer.transform.position.dimensionsSeparated = true;
            parentLayer.transform.xPosition.setValueAtTime(0, -400);
            parentLayer.transform.xPosition.setValueAtTime(20 * frameDuration, 900);
        } else {
            parentLayer.autoOrient = AutoOrientType.ALONG_PATH;
            animatePosition(parentLayer, 0, [960, -400], 20, [960, 500]);
        }
        for (i = 0; i < frames.length; i++) corners.push(getCorner(composition, childLayer, frames[i]));

        composition.time = 0;
        checkNoReport(compose(composition, [childLayer]));
        var outerLayer = findLayer(composition, 'Special Child Comp 1');
        checkInsideFrame('Layer', outerLayer);
        for (i = 0; i < frames.length; i++) {
            checkPoint('Position at frame ' + frames[i], getCorner(composition, outerLayer, frames[i]), corners[i]);
        }
    }

    /* 3D layers sort and cut each other by their depth. They are reported when they were shown together. */
    function testComposeReportedSpace() {
        var composition = createComposition('Space', 25);
        var names = ['Space A', 'Space B', 'Space Alone', 'Space Flat', 'Space Adjustment', 'Space Hidden'];
        var spans = [[0, 50], [20, 60], [60, 80], [60, 80], [60, 80], [60, 80]];
        var layers = [];

        for (var i = 0; i < names.length; i++) {
            layers.push(createSolid(composition, names[i], spans[i][0], spans[i][1]));
            layers[i].threeDLayer = names[i] !== 'Space Flat';
        }
        layers[4].adjustmentLayer = true;
        layers[5].enabled = false;
        var nullLayer = composition.layers.addNull();
        nullLayer.threeDLayer = true;

        checkEqual('Reported layers', compose(composition, layers.slice(0, 5)).spatialNames.sort().join(', '), 'Space A, Space B');
    }

    /* A matte that has a parent of its own loses it when its layer has none to hand over. */
    function testComposeReportedMatteParent() {
        var composition = createComposition('Matte Link', 25);
        var parentLayer = createSolid(composition, 'Link Parent', 0, 50);
        var fillLayer = createSolid(composition, 'Link Fill', 0, 50);
        var matteLayer = createSolid(composition, 'Link Matte', 0, 50);
        setMatte(fillLayer, matteLayer);
        matteLayer.parent = parentLayer;

        var report = compose(composition, [fillLayer]);
        checkEqual('Detached', report.detachedNames.join(', '), 'Link Fill');
        checkEqual('Following a parent', report.matteNames.join(', '), '');
    }

    /* A 3D layer and a camera cannot hand their parent over to the flat new layer. A 2D layer cannot
       keep a 3D parent either. */
    function testComposeSpatialChild() {
        var composition = createComposition('Spatial', 25);
        var parentLayer = createSolid(composition, 'Spatial Parent', 0, 50);
        var solidLayer = createSolid(composition, 'Spatial Solid', 0, 50);
        var cameraLayer = composition.layers.addCamera('Spatial Camera', [960, 540]);
        var spatialParent = createSolid(composition, 'Spatial Holder', 0, 50);
        var flatLayer = createSolid(composition, 'Spatial Flat', 0, 50);
        spatialParent.threeDLayer = true;
        flatLayer.parent = spatialParent;
        solidLayer.threeDLayer = true;
        solidLayer.parent = parentLayer;
        cameraLayer.parent = parentLayer;

        var report = compose(composition, [solidLayer, cameraLayer, flatLayer]);
        checkEqual('Reported layers', report.detachedNames.sort().join(', '), 'Spatial Camera, Spatial Flat, Spatial Solid');
        check('2D layer', findLayer(composition, 'Spatial Flat Comp 1').parent === null);
        check('3D layer', findLayer(composition, 'Spatial Solid Comp 1').parent === null);
        check('Camera', findLayer(composition, 'Spatial Camera Comp 1').parent === null);
    }

    /* A layer that cannot keep its moving parent must stay where it is at the current time. */
    function testComposeDetachedPlace() {
        var composition = createComposition('Detached', 25);
        var parentLayer = createSolid(composition, 'Det Parent', 0, 50);
        var solidLayer = createSolid(composition, 'Det Solid', 0, 50);
        var cameraLayer = composition.layers.addCamera('Det Camera', [960, 540]);
        parentLayer.transform.position.setValueAtTime(0, [960, 540]);
        parentLayer.transform.position.setValueAtTime(40 * frameDuration, [1360, 540]);
        solidLayer.threeDLayer = true;
        composition.time = 0;
        solidLayer.parent = parentLayer;
        cameraLayer.parent = parentLayer;
        composition.time = 20 * frameDuration;

        /* The values without a parent are the places in the composition. */
        solidLayer.parent = null;
        cameraLayer.parent = null;
        var solidPosition = solidLayer.transform.position.value;
        var cameraPosition = cameraLayer.transform.position.value;
        solidLayer.parent = parentLayer;
        cameraLayer.parent = parentLayer;

        compose(composition, [solidLayer, cameraLayer]);
        checkPoint('3D layer', findLayer(composition, 'Det Solid Comp 1').source.layer(1).transform.position.value, solidPosition);
        checkPoint('Camera', findLayer(composition, 'Det Camera Comp 1').source.layer(1).transform.position.value, cameraPosition);
    }

    /* Many layers at once, selected with gaps between them. */
    function testComposeManyLayers() {
        var composition = createComposition('Many', 25);
        var layerCount = 40;
        var layers = [];
        var i;

        for (i = 0; i < layerCount; i++) {
            var layer = createSolid(composition, 'Many ' + i, i, i + 20);
            if (i % 2 === 0) layers.push(layer);
        }
        var names = getLayerNames(composition);
        compose(composition, layers);

        checkEqual('Number of layers', composition.numLayers, layerCount);
        for (i = 0; i < layerCount; i++) {
            /* The layer that was made last is at the top. */
            var startFrame = layerCount - 1 - i;
            var expectedName = names[i] + (startFrame % 2 === 0 ? ' Comp 1' : '');
            checkEqual('Layer ' + (i + 1), composition.layer(i + 1).name, expectedName);
            checkSpan('Layer ' + (i + 1), composition.layer(i + 1), startFrame, startFrame + 20);
        }
        checkEqual('Selected layers', composition.selectedLayers.length, layers.length);
    }


    /* ---------- Add ---------- */

    function testAdd(label, frameRate) {
        var layerType = getType(label);
        var composition = createComposition('Add ' + label + ' ' + frameRate, frameRate);
        var lowLayer = createSolid(composition, 'Low', 10, 40);
        var highLayer = createSolid(composition, 'High', 1320, 1350);
        var newLayer;

        /* One layer above each selected layer. */
        add(composition, [highLayer, lowLayer], layerType, '3D Parent');
        checkEqual('Number of layers', composition.numLayers, 4);
        checkEqual('Order', highLayer.index + ', ' + lowLayer.index, '2, 4');
        checkSpan('Lower layer', composition.layer(3), 10, 40);
        checkSpan('Layer after the end', composition.layer(1), 1320, 1350);
        check('3D', composition.layer(1).threeDLayer && composition.layer(3).threeDLayer);
        check('3D, selected layers', !highLayer.threeDLayer && !lowLayer.threeDLayer);
        check('Parent', highLayer.parent.index === 1 && lowLayer.parent.index === 3);
        check('Selection', composition.layer(1).selected && composition.layer(3).selected && composition.selectedLayers.length === 2);
        checkEqual('Adjustment switch', composition.layer(1).adjustmentLayer === true, label === 'Adjustment');

        /* One layer above the whole selection, with the later layer at the top and at the bottom. */
        add(composition, [lowLayer, highLayer], layerType, 'Batch Parent');
        checkEqual('Batch, number of layers', composition.numLayers, 5);
        checkEqual('Batch, position', highLayer.index, 3);
        checkSpan('Batch', composition.layer(2), 10, 1350);
        check('Batch, parent', highLayer.parent.index === 2 && lowLayer.parent.index === 2);
        check('Batch, 3D', !composition.layer(2).threeDLayer);

        highLayer.moveToEnd();
        add(composition, [highLayer, lowLayer], layerType, 'Batch');
        checkSpan('Batch in other order', composition.layer(lowLayer.index - 1), 10, 1350);

        /* One frame above each selected layer, then one frame above the whole selection. */
        composition.time = 25 * frameDuration;
        add(composition, [lowLayer, highLayer], layerType, 'Frame');
        checkSpan('Frame, first layer', composition.layer(lowLayer.index - 1), 25, 26);
        checkSpan('Frame, second layer', composition.layer(highLayer.index - 1), 25, 26);
        checkFrames('Frame, time', composition.time, 26);

        add(composition, [lowLayer, highLayer], layerType, 'Batch Frame');
        checkSpan('Batch frame', composition.layer(lowLayer.index - 1), 26, 27);
        checkFrames('Batch frame, time', composition.time, 27);

        /* Nothing selected: the new layer covers the work area. */
        composition.workAreaStart = 30 * frameDuration;
        composition.workAreaDuration = 60 * frameDuration;
        add(composition, [], layerType, 'Parent Batch');
        newLayer = composition.layer(1);
        checkSpan('Work area', newLayer, 30, 90);
        check('Work area, selection', newLayer.selected && composition.selectedLayers.length === 1);

        checkSpan('Selected layer, unchanged', lowLayer, 10, 40);
        if (newLayer.source) checkEqual('Source name', newLayer.source.name, newLayer.name);
    }

    /* A reversed layer reports its in point after its out point. */
    function testAddTimes() {
        var composition = createComposition('Add Times', 25);
        var layerType = getType('Null Object');
        var earlyLayer = createSolid(composition, 'Early', -30, 20);
        var reversedLayer = createSolid(composition, 'Reversed', 20, 60);
        reversedLayer.stretch = -100;
        var frames = getFrames(reversedLayer);

        add(composition, [earlyLayer, reversedLayer], layerType, '');
        checkSpan('Before the start', composition.layer(earlyLayer.index - 1), -30, 20);
        checkSpan('Reversed', composition.layer(reversedLayer.index - 1), frames.start, frames.end);

        add(composition, [earlyLayer, reversedLayer], layerType, 'Batch');
        checkSpan('Batch', composition.layer(reversedLayer.index - 1), Math.min(-30, frames.start), Math.max(20, frames.end));
    }

    /* A batch goes above the topmost selected layer, whatever the order of the selection. */
    function testAddBatchPosition() {
        var composition = createComposition('Batch Position', 25);
        var lowLayer = createSolid(composition, 'Low', 0, 50);
        createSolid(composition, 'Between', 0, 50);
        var highLayer = createSolid(composition, 'High', 0, 50);
        createSolid(composition, 'Top', 0, 50);

        add(composition, [lowLayer, highLayer], getType('Null Object'), 'Batch');
        checkEqual('Lower layer first', getLayerNames(composition).slice(2).join(', '), 'High, Between, Low');
        add(composition, [highLayer, lowLayer], getType('Null Object'), 'Batch');
        checkEqual('Upper layer first', getLayerNames(composition).slice(3).join(', '), 'High, Between, Low');
    }

    /* The new layer replaces an earlier parent. The selected layer stays in place, and the new layer
       is not linked to anything. */
    function testAddReplacesParent() {
        var composition = createComposition('Replace', 25);
        var oldParent = createSolid(composition, 'Old Parent', 0, 50);
        var layer = createSolid(composition, 'Replaced', 0, 50);
        oldParent.transform.position.setValue([400, 300]);
        oldParent.transform.rotation.setValue(30);
        layer.parent = oldParent;
        var corner = getCorner(composition, layer, 10);

        add(composition, [layer], getType('Null Object'), 'Parent');
        checkEqual('Parent', layer.parent.index, layer.index - 1);
        check('New layer', composition.layer(layer.index - 1).parent === null);
        checkPoint('Position', getCorner(composition, layer, 10), corner);
    }

    /* Layers that are not selected stay as they are, also when they are locked. */
    function testAddLeavesOthers() {
        var composition = createComposition('Others', 25);
        var lockedLayer = createSolid(composition, 'Locked', 5, 45);
        var layer = createSolid(composition, 'Chosen', 10, 40);
        lockedLayer.locked = true;

        add(composition, [layer], getType('Null Object'), '3D Batch Parent');
        checkSpan('Locked layer', lockedLayer, 5, 45);
        check('Locked layer, switches', lockedLayer.locked && !lockedLayer.threeDLayer && lockedLayer.parent === null);
        checkEqual('Locked layer, position', lockedLayer.index, 3);
    }

    /* A composition selected in the Project panel is used even when another one is open. */
    function testAddToClosedComposition() {
        var target = createComposition('Closed', 25);
        var other = createComposition('Open', 25);
        target.selected = true;
        layero.add(target, getType('Adjustment'), { threeD: false, batch: false, frame: false, parent: false });
        target.selected = false;

        checkEqual('Selected composition', target.numLayers, 1);
        checkEqual('Open composition', other.numLayers, 0);
        check('Adjustment switch', target.layer(1).adjustmentLayer);
    }

    /* Steps through many frames, where rounding errors would add up. */
    function testFrameSteps(frameRate) {
        var composition = createComposition('Frame ' + frameRate, frameRate);
        var layerType = getType('Null Object');

        composition.time = 0;
        for (var frame = 0; frame < 30; frame++) {
            add(composition, [], layerType, 'Frame');
            checkSpan('Frame ' + frame, composition.layer(1), frame, frame + 1);
            checkFrames('Frame ' + frame + ', time', composition.time, frame + 1);
        }

        var lastFrame = Math.round(composition.duration / frameDuration) - 1;
        composition.time = (lastFrame - 1) * frameDuration;
        add(composition, [], layerType, 'Frame');
        checkFrames('Frame before the last, time', composition.time, lastFrame);
        add(composition, [], layerType, 'Frame');
        checkSpan('Last frame', composition.layer(1), lastFrame, lastFrame + 1);
        checkFrames('Last frame, time', composition.time, lastFrame);
    }

    /* The current time can be between two frames. Every new layer must still cover a whole frame, and the
       first one must be shown at this time. */
    function testAddBetweenFrames(frame) {
        var composition = createComposition('Between ' + frame, 25);
        var layerType = getType('Null Object');
        composition.time = frame * frameDuration;
        var time = composition.time;
        var firstFrame = Math.floor(time / frameDuration + 0.01);

        for (var i = 0; i < 3; i++) {
            add(composition, [], layerType, 'Frame');
            checkSpan('Layer ' + i, composition.layer(1), firstFrame + i, firstFrame + i + 1);
            checkFrames('Time ' + i, composition.time, firstFrame + i + 1);
        }
        check('Shown at the current time', composition.layer(3).activeAtTime(time + 0.005 * frameDuration));
    }

    /* The Parent option links every type of layer with a transform, so also cameras and lights. */
    function testAddParentTypes() {
        var composition = createComposition('Parent Types', 25);
        var layers = [
            createSolid(composition, 'Kin Solid', 0, 50),
            composition.layers.addText('Kin Text'),
            composition.layers.addShape(),
            composition.layers.addNull(),
            composition.layers.addCamera('Kin Camera', [960, 540]),
            composition.layers.addLight('Kin Light', [960, 540])
        ];
        var names = ['Solid', 'Text', 'Shape', 'Null', 'Camera', 'Light'];

        add(composition, layers, getType('Null Object'), 'Batch Parent');
        for (var i = 0; i < layers.length; i++) {
            check(names[i], layers[i].parent !== null && layers[i].parent.index === 1, layers[i].parent ? layers[i].parent.name : 'no parent');
        }
    }

    /* Cameras and lights act on the selected layers when the 3D option is on. */
    function testCameraAndLight(label) {
        var composition = createComposition('Targets ' + label, 25);
        var lowLayer = createSolid(composition, 'Low', 20, 60);
        var highLayer = createSolid(composition, 'High', 10, 40);
        var layerType = {
            label: label,
            layerName: 'Target ' + label,
            create: function (targetComposition, name) {
                var layers = targetComposition.layers;
                return label === 'Camera' ? layers.addCamera(name, [960, 540]) : layers.addLight(name, [960, 540]);
            }
        };

        add(composition, [highLayer], layerType, '3D Parent');
        check('3D, selected layer', highLayer.threeDLayer && !lowLayer.threeDLayer);
        check('Parent', highLayer.parent !== null && highLayer.parent.index === 1);
        checkSpan('New layer', composition.layer(1), 10, 40);

        /* Copies are made this way after the native dialog has made the first layer. */
        var copy = getType(label).createCopy(composition, 'Copy', composition.layer(1));
        checkEqual('Copy, number of layers', composition.numLayers, 4);
        check('Copy, type', label === 'Camera' ? copy instanceof CameraLayer : copy instanceof LightLayer);
    }

    /* Follows the path of Camera, Light and Solid with a native command that opens no dialog. */
    function testNativeCommand(commandName, copiesFrom) {
        var composition = createComposition('Command ' + commandName, 25);
        var commandId = app.findMenuCommandId(commandName);
        if (commandId) app.executeCommand(commandId);
        if (composition.numLayers === 0) {
            currentResult.note = 'the command is not available';
            return;
        }
        composition.layer(1).remove();

        var layers = [createSolid(composition, 'C', 30, 60), createSolid(composition, 'B', 20, 50), createSolid(composition, 'A', 10, 40)];
        var layerType = { label: commandName, layerName: 'Unused', dialogCommand: commandId, createCopy: getType(copiesFrom).createCopy };
        add(composition, layers, layerType, 'Parent');

        checkEqual('Number of layers', composition.numLayers, 6);
        checkEqual('Order', [layers[2].index, layers[1].index, layers[0].index].join(', '), '2, 4, 6');
        checkSpan('First layer', composition.layer(1), 10, 40);
        checkSpan('Second layer', composition.layer(3), 20, 50);
        checkSpan('Third layer', composition.layer(5), 30, 60);
        checkEqual('Selected layers', composition.selectedLayers.length, 3);
        check('Parent', layers[2].parent.index === 1 && layers[1].parent.index === 3 && layers[0].parent.index === 5);

        var names = [composition.layer(1).name, composition.layer(3).name, composition.layer(5).name].sort();
        var baseName = layero.removeTrailingNumber(names[0]);
        check('Name comes from the command', baseName !== 'Unused' && baseName !== '', baseName);
        check('Different names', names[0] !== names[1] && names[1] !== names[2], names.join(', '));
        check('Same base name', layero.removeTrailingNumber(names[1]) === baseName && layero.removeTrailingNumber(names[2]) === baseName);

        if (copiesFrom === 'Solid') {
            var first = composition.layer(1).source;
            var last = composition.layer(5).source;
            check('Solids, own project items', first.id !== last.id);
            checkEqual('Solids, size', first.width + ' x ' + first.height, last.width + ' x ' + last.height);
            checkEqual('Solids, color', first.mainSource.color.join(', '), last.mainSource.color.join(', '));
        }
    }

    /* The middle of the text must be in the middle of the composition. */
    function testAddTextPosition() {
        var composition = createComposition('Text Position', 25);
        add(composition, [], getType('Text'), '');
        var layer = composition.layer(1);
        if (!layer.sourceRectAtTime) {
            currentResult.note = 'text cannot be measured in this version';
            return;
        }

        var bounds = layer.sourceRectAtTime(composition.time, false);
        checkPoint('Anchor point', layer.transform.anchorPoint.value, [bounds.left + bounds.width / 2, bounds.top + bounds.height / 2]);
        checkPoint('Position', layer.transform.position.value, [960, 540]);
    }

    /* The fixed ID must make an adjustment layer in every language of After Effects. */
    function testAdjustmentCommand() {
        var composition = createComposition('Adjustment Command', 25);
        app.executeCommand(layero.adjustmentCommand);
        checkEqual('Number of layers', composition.numLayers, 1);
        check('Adjustment switch', composition.layer(1).adjustmentLayer);
    }

    /* A cancelled dialog adds nothing and keeps the selection. "Deselect All" adds no layer either. */
    function testCancelledDialog() {
        var composition = createComposition('Cancelled', 25);
        var layers = [createSolid(composition, 'A', 0, 10), createSolid(composition, 'B', 0, 10)];
        createSolid(composition, 'C', 0, 10);
        composition.time = 5 * frameDuration;
        add(composition, layers, { label: 'Cancelled', layerName: 'Unused', dialogCommand: 2004 }, 'Frame Parent');

        checkEqual('Number of layers', composition.numLayers, 3);
        check('Selection', layers[0].selected && layers[1].selected && composition.selectedLayers.length === 2);
        check('Parent', layers[0].parent === null && layers[1].parent === null);
        checkFrames('Time', composition.time, 5);
    }

    /* An invalid command adds nothing and keeps the selection, whether or not it causes an error. */
    function testFailedCommand() {
        var composition = createComposition('Failed', 25);
        var layer = createSolid(composition, 'A', 0, 10);
        createSolid(composition, 'B', 0, 10);

        try {
            add(composition, [layer], { label: 'Failed', layerName: 'Unused', dialogCommand: 'not a number' }, '');
        } catch (error) {
            currentResult.note = 'error: ' + error.message;
        }
        checkEqual('Number of layers', composition.numLayers, 2);
        check('Selection', layer.selected && composition.selectedLayers.length === 1);
    }

    /* Before After Effects 23, a new layer must not separate a layer from its track matte. */
    function testAddWithMatte() {
        var composition = createComposition('Matte Pair', 25);
        var fillLayer = createSolid(composition, 'Pair Fill', 10, 40);
        var matteLayer = createSolid(composition, 'Pair Matte', 10, 40);

        setMatte(fillLayer, matteLayer);
        add(composition, [fillLayer], getType('Null Object'), '');

        check('Fill has a matte', fillLayer.hasTrackMatte);
        checkEqual('Position', matteLayer.index, hasFreeMattes() ? 1 : 2);
        if (hasFreeMattes()) checkEqual('Matte', fillLayer.trackMatteLayer.name, 'Pair Matte');
    }


    /* ---------- Numbering ---------- */

    function testNumbering() {
        var first = createComposition('Numbering A', 25);
        var second = createComposition('Numbering B', 25);
        var layerType = { label: 'Zeta', layerName: 'Zeta', create: getType('Null Object').create };

        function addTo(composition) {
            add(composition, [], layerType, '');
            return composition.layer(1);
        }

        checkEqual('First', addTo(first).name, 'Zeta 1');
        checkEqual('Other composition', addTo(second).name, 'Zeta 2');
        checkEqual('First composition again', addTo(first).name, 'Zeta 3');
        checkEqual('Source name', first.layer(1).source.name, 'Zeta 3');

        second.layer(1).name = 'ZETA 40';
        checkEqual('Upper case', addTo(first).name, 'Zeta 41');
        first.layer(1).remove();
        checkEqual('Unused solid', addTo(second).name, 'Zeta 42');

        second.layer(1).name = 'Zeta 90 copy';
        second.layer(1).source.name = 'Zeta90';
        checkEqual('Similar names', addTo(first).name, 'Zeta 42');

        add(first, [first.layer(1), first.layer(2), first.layer(3)], layerType, '');
        checkEqual('Several layers', [first.layer(1).name, first.layer(3).name, first.layer(5).name].sort().join(', '), 'Zeta 43, Zeta 44, Zeta 45');
    }

    /* Mixes types and compositions. Every name must be used once, without gaps. */
    function testNumberingMixed() {
        var compositions = [createComposition('Mixed A', 25), createComposition('Mixed B', 30), createComposition('Mixed C', 24)];
        var labels = ['Null Object', 'Shape', 'Text'];
        var names = [];
        var layerTypes = [];
        var i;

        for (i = 0; i < labels.length; i++) {
            layerTypes.push({ label: labels[i], layerName: 'Mixed ' + labels[i], create: getType(labels[i]).create });
        }
        for (i = 0; i < 45; i++) {
            var composition = compositions[Math.floor(i / 2) % 3];
            add(composition, [], layerTypes[i % 3], '');
            names.push(composition.layer(1).name);
        }
        for (i = 0; i < names.length; i++) {
            checkEqual('Name ' + (i + 1), names[i], 'Mixed ' + labels[i % 3] + ' ' + (Math.floor(i / 3) + 1));
        }
    }

    function testNumberingRules() {
        checkEqual('No names', layero.getNextNumber('Null', []), 1);
        checkEqual('Highest number', layero.getNextNumber('Null', ['Null 2', 'Null 10', 'Null 9']), 11);
        checkEqual('Leading zeros', layero.getNextNumber('Null', ['Null 007']), 8);
        checkEqual('Upper and lower case', layero.getNextNumber('nULL', ['Null 4']), 5);
        checkEqual('Other names', layero.getNextNumber('Null', ['Null', 'Null 5 copy', 'My Null 6', 'Null7', 'Null -8', 'Null 1.5']), 1);
        checkEqual('Special characters', layero.getNextNumber('a.b*(c)[d]$', ['a.b*(c)[d]$ 3', 'aXb*(c)[d]$ 9']), 4);
        checkEqual('Built-in names', layero.getNextNumber('constructor', ['constructor 1', 'toString 5']), 2);

        checkEqual('Separate number', layero.removeTrailingNumber('Red Solid 3'), 'Red Solid');
        checkEqual('Attached number', layero.removeTrailingNumber('Top10'), 'Top10');
        checkEqual('Number only', layero.removeTrailingNumber('3'), '');
        checkEqual('No number', layero.removeTrailingNumber('Red Solid'), 'Red Solid');
        checkEqual('Two numbers', layero.removeTrailingNumber('Shot 5 12'), 'Shot 5');
    }

    /* Returns the middle of the content of a layer, in the space of the layer. */
    function getMiddle(composition, layer) {
        var bounds = layer.sourceRectAtTime(composition.time, false);
        return [bounds.left + bounds.width / 2, bounds.top + bounds.height / 2];
    }

    /* Returns the depth of the middle of a layer in the composition, measured by a temporary layer. */
    function getWorldDepth(composition, layer) {
        var middle = getMiddle(composition, layer);
        var measure = composition.layers.addShape();
        measure.threeDLayer = true;
        measure.moveToEnd();
        measure.transform.position.expression = 'var target = thisComp.layer(' + layer.index + ');\n' +
            'var place = target.toWorld([' + middle.join(', ') + ', 0]);\n' +
            '[place[0], place[1], place.length > 2 ? place[2] : 0];';
        var depth = measure.transform.position.value[2];
        measure.remove();
        return depth;
    }

    /* Centers layers at a frame and checks everything that is the same for all of them: the middle of
       their content is in the middle of the composition, and nothing else has changed.
       expectedReport: the names of the layers whose expressions are turned off, and of the ones that cannot
                       be centered, such as 'Name 1 | Name 2' */
    function checkCenter(composition, layers, frame, expectedReport) {
        var names = [];
        var newNames = [];
        var itemCount = app.project.numItems;
        var i;
        for (i = 1; i <= composition.numLayers; i++) names.push(composition.layer(i).name);

        composition.time = frame * frameDuration;
        selectLayers(composition, layers);
        var report = layero.center(composition);

        for (i = 1; i <= composition.numLayers; i++) newNames.push(composition.layer(i).name);
        checkEqual('Report', report.overriddenNames.sort().join(', ') + ' | ' + report.failedNames.join(', '), expectedReport || ' | ');
        checkEqual('Layers without a position', report.placelessNames.join(', '), '');
        for (i = 0; i < report.errors.length; i++) check('Error', false, report.errors[i].names.join(', ') + ': ' + report.errors[i].text);
        checkEqual('Layers', newNames.join(', '), names.join(', '));
        checkEqual('Project items', app.project.numItems, itemCount);
        checkEqual('Selected layers', composition.selectedLayers.length, layers.length);
        checkFrames('Current time', composition.time, frame);
        for (i = 0; i < layers.length; i++) {
            if (!layers[i].sourcePointToComp || (report.failedNames.join(', ') + ',').indexOf(layers[i].name + ',') !== -1) continue;
            var middle = getMiddle(composition, layers[i]);
            checkPoint(layers[i].name + ', place', layers[i].sourcePointToComp(middle), [960, 540]);
            checkPoint(layers[i].name + ', anchor point', layers[i].transform.anchorPoint.value, middle);
        }
        return report;
    }

    function testCenterTypes() {
        var composition = createComposition('Center Types', 25);
        var solidLayer = createSolid(composition, 'Mid Solid', 0, 50);
        var textLayer = composition.layers.addText('Centered text');
        var shapeLayer = composition.layers.addShape();
        var nullLayer = composition.layers.addNull();
        var layers = [solidLayer, textLayer, shapeLayer, nullLayer];

        textLayer.name = 'Mid Text';
        shapeLayer.name = 'Mid Shape';
        nullLayer.name = 'Mid Null';
        for (var i = 0; i < layers.length; i++) {
            layers[i].transform.position.setValue([300 + 50 * i, 200]);
            layers[i].transform.rotation.setValue(30 * i);
            layers[i].transform.scale.setValue([80 + 20 * i, 120]);
        }
        solidLayer.transform.anchorPoint.setValue([0, 0]);

        checkCenter(composition, layers, 10);
        check('Exact position', solidLayer.transform.position.value[0] === 960 && solidLayer.transform.position.value[1] === 540, solidLayer.transform.position.value.join(', '));
        checkEqual('No keyframes', solidLayer.transform.position.numKeys + solidLayer.transform.anchorPoint.numKeys, 0);
    }

    /* The parents can be turned, scaled and animated. They can also be selected, in any order. */
    function testCenterParents(selectsParents) {
        var composition = createComposition('Center Parents ' + selectsParents, 25);
        var layers = [];

        composition.time = 0;
        for (var i = 0; i < 4; i++) {
            layers.push(createSolid(composition, 'Tree ' + i, 0, 100));
            layers[i].transform.position.setValue([400 + 200 * i, 300 + 100 * i]);
            layers[i].transform.rotation.setValue(25 * i);
            layers[i].transform.anchorPoint.setValue([10 * i, 20]);
        }
        /* The first layers are linked to the later ones. */
        for (i = 0; i < 3; i++) layers[i].parent = layers[i + 1];
        layers[3].transform.scale.setValue([150, 150]);
        animatePosition(layers[3], 0, [500, 400], 50, [1200, 700]);

        checkCenter(composition, selectsParents ? layers : [layers[0]], 20);
        checkEqual('Parent', layers[0].parent.name, 'Tree 1');
    }

    /* The layer is centered at the current time. At the other keyframes, its picture stays in place although
       the anchor point is another one. */
    function testCenterKeyframes(currentFrame, isSeparated, hasParent) {
        var composition = createComposition('Center Keys', 25);
        var layer = createSolid(composition, 'Keyed', 0, 100);
        var transform = layer.transform;
        var keyFrames = [10, 40, 80];
        var corners = [];
        var i;

        composition.time = 0;
        transform.anchorPoint.setValue([0, 0]);
        transform.rotation.setValueAtTime(0, 0);
        transform.rotation.setValueAtTime(80 * frameDuration, 90);
        if (hasParent) {
            var parentLayer = createSolid(composition, 'Keyed Parent', 0, 100);
            parentLayer.transform.rotation.setValue(30);
            layer.parent = parentLayer;
        }
        if (isSeparated) transform.position.dimensionsSeparated = true;
        for (i = 0; i < keyFrames.length; i++) {
            var place = [300 + 200 * i, 200 + 150 * i];
            if (isSeparated) {
                transform.position.getSeparationFollower(0).setValueAtTime(keyFrames[i] * frameDuration, place[0]);
                transform.position.getSeparationFollower(1).setValueAtTime(keyFrames[i] * frameDuration, place[1]);
            } else {
                transform.position.setValueAtTime(keyFrames[i] * frameDuration, place);
            }
        }
        for (i = 0; i < keyFrames.length; i++) corners.push(getCorner(composition, layer, keyFrames[i]));

        checkCenter(composition, [layer], currentFrame);
        var property = isSeparated ? transform.position.getSeparationFollower(0) : transform.position;
        checkEqual('Number of keyframes', property.numKeys, currentFrame === 40 ? 3 : 4);
        for (i = 0; i < keyFrames.length; i++) {
            if (keyFrames[i] !== currentFrame) checkPoint('Picture at frame ' + keyFrames[i], getCorner(composition, layer, keyFrames[i]), corners[i]);
        }
    }

    /* An expression is only turned off when it keeps the layer away from the center. */
    function testCenterExpressions() {
        var composition = createComposition('Center Expressions', 25);
        var names = ['Rig Fixed', 'Rig Offset', 'Rig Centered', 'Rig Anchor'];
        var layers = [];
        for (var i = 0; i < names.length; i++) {
            layers.push(createSolid(composition, names[i], 0, 50));
            layers[i].transform.position.setValue([400, 300]);
        }
        layers[0].transform.position.expression = '[100, 200]';
        layers[1].transform.anchorPoint.setValue([20, 20]);
        layers[1].transform.position.expression = 'value + [50, 0]';
        layers[2].transform.position.expression = '[thisComp.width / 2, thisComp.height / 2]';
        layers[3].transform.anchorPoint.setValue([0, 0]);
        layers[3].transform.anchorPoint.expression = 'var bounds = sourceRectAtTime();\n[bounds.left + bounds.width / 2, bounds.top + bounds.height / 2]';

        checkCenter(composition, layers, 10, 'Rig Fixed, Rig Offset | ');
        check('Expression that centers the position', layers[2].transform.position.expressionEnabled);
        check('Expression that centers the anchor point', layers[3].transform.anchorPoint.expressionEnabled);
    }

    /* A 3D layer keeps its depth, also when it is turned and linked to a turned 3D layer. */
    function testCenter3D() {
        var composition = createComposition('Center 3D', 25);
        var parentLayer = createSolid(composition, 'Space Parent', 0, 50);
        var names = ['Space Plain', 'Space Turned', 'Space Linked', 'Space Separated'];
        var layers = [];
        var depths = [];
        var i;

        parentLayer.threeDLayer = true;
        parentLayer.transform.position.setValue([700, 400, 250]);
        parentLayer.transform.yRotation.setValue(35);
        for (i = 0; i < names.length; i++) {
            layers.push(createSolid(composition, names[i], 0, 50));
            layers[i].threeDLayer = true;
            layers[i].transform.position.setValue([300 + 100 * i, 200, 150 * i - 200]);
            layers[i].transform.anchorPoint.setValue([0, 0, i === 1 ? 40 : 0]);
            if (i > 0) layers[i].transform.yRotation.setValue(50);
            if (i > 0) layers[i].transform.xRotation.setValue(-20);
        }
        layers[2].parent = parentLayer;
        layers[3].transform.position.dimensionsSeparated = true;
        for (i = 0; i < names.length; i++) depths.push(getWorldDepth(composition, layers[i]));

        checkCenter(composition, layers, 10);
        for (i = 0; i < names.length; i++) {
            var depth = getWorldDepth(composition, layers[i]);
            check(names[i] + ', depth', Math.abs(depth - depths[i]) < PIXEL_TOLERANCE, depth + ', expected ' + depths[i]);
        }
    }

    /* Cameras and lights are centered together with their point of interest, and keep their depth. */
    function testCenterCameras() {
        var composition = createComposition('Center Cameras', 25);
        var layers = [
            composition.layers.addCamera('View Two-Node', [500, 300]),
            composition.layers.addCamera('View One-Node', [500, 300]),
            composition.layers.addLight('View Spot', [500, 300]),
            composition.layers.addLight('View Point', [500, 300])
        ];
        layers[1].autoOrient = AutoOrientType.NO_AUTO_ORIENT;
        layers[2].lightType = LightType.SPOT;
        layers[3].lightType = LightType.POINT;
        for (var i = 0; i < layers.length; i++) layers[i].transform.position.setValue([600, 350, -900]);
        layers[0].transform.pointOfInterest.setValue([500, 300, 70]);

        checkCenter(composition, layers, 10);
        for (i = 0; i < layers.length; i++) {
            checkPoint(layers[i].name + ', position', layers[i].transform.position.value, [960, 540]);
            checkEqual(layers[i].name + ', depth', layers[i].transform.position.value[2], -900);
        }
        checkPoint('Point of interest', layers[0].transform.pointOfInterest.value, [960, 540]);
        checkEqual('Point of interest, depth', layers[0].transform.pointOfInterest.value[2], 70);
    }

    /* An animated camera gets a keyframe at the current time. Its other keyframes stay as they are. */
    function testCenterMovingCamera(isSeparated) {
        var composition = createComposition('Center Moving Camera', 25);
        var cameraLayer = composition.layers.addCamera('Flight', [960, 540]);
        var position = cameraLayer.transform.position;
        var places = [[300, 200, -1500], [1500, 900, -700]];
        var properties = [position];
        var i;

        if (isSeparated) {
            position.dimensionsSeparated = true;
            properties = [position.getSeparationFollower(0), position.getSeparationFollower(1), position.getSeparationFollower(2)];
        }
        for (i = 0; i < properties.length; i++) {
            properties[i].setValueAtTime(0, isSeparated ? places[0][i] : places[0]);
            properties[i].setValueAtTime(60 * frameDuration, isSeparated ? places[1][i] : places[1]);
        }

        /* Returns the position of the camera at a frame, also with separate dimensions. */
        function getPlace(frame) {
            if (!isSeparated) return position.valueAtTime(frame * frameDuration, false);
            var place = [];
            for (var j = 0; j < 3; j++) place.push(properties[j].valueAtTime(frame * frameDuration, false));
            return place;
        }

        var depth = getPlace(20)[2];
        checkCenter(composition, [cameraLayer], 20);
        checkPoint('Current time', getPlace(20), [960, 540]);
        check('Depth', Math.abs(getPlace(20)[2] - depth) < PIXEL_TOLERANCE, getPlace(20)[2] + ', expected ' + depth);
        checkPoint('First keyframe', getPlace(0), places[0]);
        checkPoint('Last keyframe', getPlace(60), places[1]);
    }

    /* An ambient light has no place. It must not keep the other layers from being centered. */
    function testCenterAmbient() {
        var composition = createComposition('Center Ambient', 25);
        var lightLayer = composition.layers.addLight('Everywhere', [500, 300]);
        var layer = createSolid(composition, 'Next To Light', 0, 50);
        lightLayer.lightType = LightType.AMBIENT;
        layer.transform.position.setValue([300, 300]);

        selectLayers(composition, [lightLayer, layer]);
        var report = layero.center(composition);
        checkPoint('Other layer', layer.transform.position.value, [960, 540]);
        checkEqual('Layers without a position', report.placelessNames.join(', '), 'Everywhere');
        checkEqual('Other reports', report.failedNames.length + report.errors.length, 0);
    }

    /* A 3D layer, a camera or a light can be linked to a 2D layer, which has no depth. They must keep theirs. */
    function testCenterFlatParent() {
        var composition = createComposition('Center Flat Parent', 25);
        var names = ['Flat Plain', 'Flat Turned'];
        var layers = [];
        var depths = [];
        var i;

        /* Adds the 2D parent of a composition. */
        function addParent(targetComposition) {
            var parentLayer = createSolid(targetComposition, 'Flat Parent', 0, 50);
            parentLayer.transform.position.setValue([500, 700]);
            parentLayer.transform.rotation.setValue(25);
            parentLayer.transform.scale.setValue([80, 80]);
            return parentLayer;
        }

        var parentLayer = addParent(composition);
        for (i = 0; i < names.length; i++) {
            layers.push(createSolid(composition, names[i], 0, 50));
            layers[i].threeDLayer = true;
            layers[i].transform.position.setValue([400, 300, 220 - 500 * i]);
            layers[i].transform.anchorPoint.setValue([10, 10, 0]);
            layers[i].transform.yRotation.setValue(40 * i);
            layers[i].parent = parentLayer;
            depths.push(getWorldDepth(composition, layers[i]));
        }
        checkCenter(composition, layers, 10);
        for (i = 0; i < names.length; i++) {
            var depth = getWorldDepth(composition, layers[i]);
            check(names[i] + ', depth', Math.abs(depth - depths[i]) < PIXEL_TOLERANCE, depth + ', expected ' + depths[i]);
        }

        composition = createComposition('Center Flat Rail', 25);
        layers = [composition.layers.addCamera('Flat Camera', [960, 540]), composition.layers.addLight('Flat Light', [960, 540])];
        parentLayer = addParent(composition);
        for (i = 0; i < layers.length; i++) {
            layers[i].transform.position.setValue([600, 350, -900]);
            layers[i].parent = parentLayer;
        }
        checkCenter(composition, layers, 10);
        for (i = 0; i < layers.length; i++) {
            layers[i].parent = null;
            checkPoint(layers[i].name + ', position', layers[i].transform.position.value, [960, 540]);
            check(layers[i].name + ', depth', Math.abs(layers[i].transform.position.value[2] + 900) < PIXEL_TOLERANCE, layers[i].transform.position.value[2] + ', expected -900');
        }
    }

    /* A 2D layer follows a parent that is turned in 3D space only in a flat way. It must be centered, or at
       least be reported. */
    function testCenterTiltedParent() {
        var composition = createComposition('Center Tilted', 25);
        var parentLayer = createSolid(composition, 'Tilted Parent', 0, 100);
        var layer = createSolid(composition, 'Tilted Child', 0, 100);

        composition.time = 0;
        layer.transform.anchorPoint.setValue([0, 0]);
        parentLayer.threeDLayer = true;
        parentLayer.transform.position.setValue([700, 400, 200]);
        layer.parent = parentLayer;
        parentLayer.transform.yRotation.setValue(40);
        parentLayer.transform.xRotation.setValue(25);
        animatePosition(layer, 0, [200, 100], 60, [500, 300]);

        composition.time = 20 * frameDuration;
        selectLayers(composition, [layer]);
        var report = layero.center(composition);
        if (report.failedNames.length > 0) {
            checkEqual('Reported layers', report.failedNames.join(', '), 'Tilted Child');
        } else if (layer.sourcePointToComp) {
            checkPoint('Place', layer.sourcePointToComp(getMiddle(composition, layer)), [960, 540]);
        }
        currentResult.note = report.failedNames.length > 0 ? 'reported' : 'centered';
    }

    /* An empty shape layer has no middle, so its anchor point stays as it is. */
    function testCenterWithoutContent() {
        var composition = createComposition('Center Empty', 25);
        var layer = composition.layers.addShape();
        var bounds = layer.sourceRectAtTime(0, false);
        if (bounds.width > 0 || bounds.height > 0) {
            currentResult.note = 'an empty shape layer has a size in this version';
            return;
        }

        layer.transform.anchorPoint.setValue([40, 30]);
        layer.transform.position.setValue([300, 200]);
        selectLayers(composition, [layer]);
        var report = layero.center(composition);
        checkPoint('Anchor point', layer.transform.anchorPoint.value, [40, 30]);
        checkPoint('Position', layer.transform.position.value, [960, 540]);
        checkEqual('Reports', report.failedNames.length + report.errors.length, 0);
    }

    /* The parent of a camera is often a null that moves it. */
    function testCenterLinkedCamera() {
        var composition = createComposition('Center Linked Camera', 25);
        var parentLayer = composition.layers.addNull();
        var cameraLayer = composition.layers.addCamera('Rail Camera', [700, 400]);
        parentLayer.name = 'Rail Parent';
        parentLayer.threeDLayer = true;
        parentLayer.transform.position.setValue([100, 50, 300]);
        cameraLayer.transform.position.setValue([500, 200, -800]);
        cameraLayer.parent = parentLayer;
        parentLayer.transform.position.setValue([260, 90, 420]);

        checkCenter(composition, [cameraLayer], 10);
        cameraLayer.parent = null;
        checkPoint('Position in the composition', cameraLayer.transform.position.value, [960, 540]);
        checkPoint('Point of interest in the composition', cameraLayer.transform.pointOfInterest.value, [960, 540]);
    }

    /* A layer cannot be centered under a parent without a size. The others still are. */
    function testCenterFailure() {
        var composition = createComposition('Center Failure', 25);
        var parentLayer = createSolid(composition, 'Gone Parent', 0, 50);
        var layers = [createSolid(composition, 'Gone Child', 0, 50), createSolid(composition, 'Gone Other', 0, 50)];
        layers[0].parent = parentLayer;
        parentLayer.transform.position.setValue([300, 300]);
        parentLayer.transform.scale.setValue([0, 0]);
        layers[1].transform.position.setValue([300, 300]);

        checkCenter(composition, layers, 10, ' | Gone Child');
    }

    /* A layer that is already centered is not changed, so an animated one gets no further keyframe. */
    function testCenterTwice() {
        var composition = createComposition('Center Twice', 25);
        var layer = createSolid(composition, 'Again', 0, 100);
        animatePosition(layer, 0, [300, 300], 60, [1500, 800]);

        checkCenter(composition, [layer], 30);
        var count = layer.transform.position.numKeys;
        checkCenter(composition, [layer], 30);
        checkEqual('Number of keyframes', layer.transform.position.numKeys, count);
    }

    /* The order of the layers decides about track mattes in older versions, so it must not change. */
    function testCenterMatte() {
        var composition = createComposition('Center Matte', 25);
        var fillLayer = createSolid(composition, 'Hole Fill', 0, 50);
        var matteLayer = createSolid(composition, 'Hole Matte', 0, 50);
        var parentLayer = createSolid(composition, 'Hole Parent', 0, 50);
        setMatte(fillLayer, matteLayer);
        parentLayer.transform.rotation.setValue(15);
        fillLayer.parent = parentLayer;
        matteLayer.parent = parentLayer;
        parentLayer.transform.position.setValue([500, 200]);

        checkCenter(composition, [fillLayer, matteLayer], 10);
        check('Track matte', fillLayer.hasTrackMatte && matteLayer.isTrackMatte);
    }

    /* The panel and the messages are built from tables. This finds mistakes in new entries. */
    function testTables() {
        var i;

        /* Checks that a table has no equal values in a column. */
        function checkUnique(description, table, column) {
            for (var first = 0; first < table.length; first++) {
                check(description + ' ' + (first + 1) + ', ' + column, typeof table[first][column] === 'string' && table[first][column] !== '');
                for (var second = 0; second < first; second++) {
                    check(description + ', ' + column + ' is used once', table[first][column] !== table[second][column], table[first][column]);
                }
            }
        }

        checkUnique('Layer type', layero.layerTypes, 'label');
        checkUnique('Layer type', layero.layerTypes, 'layerName');
        checkUnique('Option', layero.options, 'key');
        checkUnique('Option', layero.options, 'label');
        checkUnique('Option', layero.options, 'helpTip');
        checkUnique('Action', layero.actions, 'label');
        checkUnique('Action', layero.actions, 'helpTip');
        checkUnique('Switch', layero.outerSwitches, 'name');
        checkUnique('Center warning', layero.centerWarnings, 'key');
        checkUnique('Center warning', layero.centerWarnings, 'text');
        checkUnique('Warning', layero.warnings, 'key');
        checkUnique('Warning', layero.warnings, 'text');

        for (i = 0; i < layero.layerTypes.length; i++) {
            var layerType = layero.layerTypes[i];
            var hasDialog = typeof layerType.dialogCommand === 'number' && typeof layerType.createCopy === 'function';
            check(layerType.label + ', one way to create it', hasDialog !== (typeof layerType.create === 'function'));
        }
        for (i = 0; i < layero.actions.length; i++) check('Action ' + (i + 1) + ', run', typeof layero.actions[i].run === 'function');
        for (i = 0; i < layero.centerWarnings.length; i++) check('Center warning ' + (i + 1) + ', applies', typeof layero.centerWarnings[i].applies === 'function');
        for (i = 0; i < layero.warnings.length; i++) check('Warning ' + (i + 1) + ', applies', typeof layero.warnings[i].applies === 'function');

        /* Every report has a list with this name for errors. */
        var keys = layero.centerWarnings.concat(layero.warnings);
        for (i = 0; i < keys.length; i++) check('Warning, key', keys[i].key !== 'errors');
    }

    /* A message lists a limited number of names, however many lists it has. */
    function testMessages() {
        var names = [];
        var manyNames = [];
        var i;

        for (i = 1; i <= 12; i++) names.push('Name ' + i);
        for (i = 1; i <= 50; i++) manyNames.push('Name ' + i);

        /* Fills the first lists of a report. */
        function getNotice(lists) {
            var report = layero.createReport(layero.warnings);
            for (var j = 0; j < lists.length; j++) report[layero.warnings[j].key] = lists[j];
            return layero.getNotice('Compose', layero.warnings, report);
        }

        checkEqual('One name', layero.listNames(['Name 1'], 10), '\n- Name 1');
        checkEqual('As many names as the limit', layero.listNames(names, 12).split('\n').length, 13);
        check('More names than the limit', layero.listNames(names, 10).indexOf('\n- Name 10\n- and 2 more') !== -1, layero.listNames(names, 10));
        while (names[0].length < 300) names[0] += ' long';
        check('Long name', layero.listNames([names[0]], 10).length < 100);

        var allLists = [];
        for (i = 0; i < layero.warnings.length; i++) allLists.push(manyNames);
        checkEqual('Nothing to report', getNotice([]), '');
        checkEqual('One kind', getNotice([['One']]).split('\n- ').length, 2);
        check('Two kinds', /- One\n[\s\S]*- Two\n/.test(getNotice([['One'], ['Two']])));
        checkEqual('One kind, many names', getNotice([manyNames]).split('\n- Name ').length - 1, 20);
        check('All kinds, number of lines', getNotice(allLists).split('\n').length <= 50, getNotice(allLists));

        /* Errors come first. Layers with the same error share one list. */
        var report = layero.createReport(layero.warnings);
        report[layero.warnings[0].key].push('Name 9');
        layero.reportError(report, 'Name 1', { message: 'First reason', line: 7 });
        layero.reportError(report, 'Name 2', new Error('Second reason'));
        layero.reportError(report, 'Name 3', { message: 'First reason', line: 7 });
        layero.reportError(report, 'Name 4', null);
        var notice = layero.getNotice('Compose', layero.warnings, report);
        checkEqual('Kinds of errors', report.errors.length, 3);
        check('Same error', /:\n- Name 1\n- Name 3\nReason: First reason \(line 7\)\n/.test(notice), notice);
        check('Order', notice.indexOf('First reason') < notice.indexOf('Second reason') && notice.indexOf('Second reason') < notice.indexOf('Name 9'), notice);
        check('Error without a text', notice.indexOf('Unknown error') !== -1 && notice.indexOf('null') === -1, notice);
        check('Version', notice.indexOf(app.version) !== -1, notice);
    }


    /* ---------- Run ---------- */

    function runAllGroups() {
        var frameRates = [12, 23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
        var ratePairs = [[24, 23.976], [23.976, 24], [25, 23.976], [30, 23.976], [24, 60], [60, 25]];
        var labels = ['Adjustment', 'Null Object', 'Shape', 'Text'];
        var closeRates = [[23.976, 24], [24, 23.976], [29.97, 30], [30, 29.97], [59.94, 60]];
        var matteLinks = ['none', 'same parent', 'matte parent', 'matte follows', 'layer follows'];
        var i;

        for (i = 0; i < frameRates.length; i++) {
            runGroup('Compose, ' + frameRates[i] + ' fps', function () { testComposeTimes(frameRates[i]); });
        }
        runGroup('Compose, late frames', testComposeLateTimes);
        runGroup('Compose, partial frames', testComposePartialFrames);
        for (i = 0; i < ratePairs.length; i++) {
            runGroup('Compose, ' + ratePairs[i][1] + ' fps in ' + ratePairs[i][0] + ' fps', function () { testComposeFrameRates(ratePairs[i][0], ratePairs[i][1]); });
            runGroup('Compose, changed from ' + ratePairs[i][0] + ' to ' + ratePairs[i][1] + ' fps', function () { testComposeChangedFrameRate(ratePairs[i][0], ratePairs[i][1]); });
        }
        for (i = 0; i < closeRates.length; i++) {
            runGroup('Compose, neighbors, changed from ' + closeRates[i][0] + ' to ' + closeRates[i][1] + ' fps', function () { testComposeNeighbors(closeRates[i][0], closeRates[i][1]); });
        }
        runGroup('Compose, moving clip with 23.976 fps in 25 fps', function () { testComposeMovingClip(25, 23.976); });
        runGroup('Compose, moving clip with 60 fps in 24 fps', function () { testComposeMovingClip(24, 60); });
        runGroup('Compose, slow', function () { testComposeStretch(200); });
        runGroup('Compose, fast', function () { testComposeStretch(50); });
        runGroup('Compose, reversed', function () { testComposeStretch(-100); });
        runGroup('Compose, content', testComposeContent);
        runGroup('Compose, layer types', testComposeTypes);
        runGroup('Compose, names', testComposeNames);
        runGroup('Compose, long text', testComposeLongText);
        runGroup('Compose, start time code', testComposeStartTimeCode);
        runGroup('Compose, child', testComposeChild);
        runGroup('Compose, child, earlier current time', function () { testComposeChildAtOtherTime('Before', 0); });
        runGroup('Compose, child, later current time', function () { testComposeChildAtOtherTime('After', 90); });
        runGroup('Compose, parent scaled from zero', function () { testComposeScaledParent(0); });
        runGroup('Compose, parent scaled from zero, later current time', function () { testComposeScaledParent(60); });
        runGroup('Compose, layer scaled from zero', testComposeScaledLayer);
        runGroup('Compose, parent scaled to zero', testComposeScaledToZero);
        runGroup('Compose, zoom', testComposeZoom);
        runGroup('Compose, parent with separate dimensions', function () { testComposeSpecialParent('separate'); });
        runGroup('Compose, parent that turns along its path', function () { testComposeSpecialParent('path'); });
        runGroup('Compose, single frames, 25 fps', function () { testComposeSingleFrames(25); });
        runGroup('Compose, single frames, 23.976 fps', function () { testComposeSingleFrames(23.976); });
        runGroup('Compose, shared parent', testComposeSharedParent);
        runGroup('Compose, three generations', testComposeFamily);
        runGroup('Compose, switches', testComposeSwitches);
        runGroup('Compose, next to a soloed layer', testComposeUnderSolo);
        runGroup('Compose, motion blur', testComposeMotionBlur);
        runGroup('Compose, parent', testComposeParent);
        runGroup('Compose, moving parent', testComposeMovingParent);
        runGroup('Compose, fill', function () { testComposeMatte('Fill Only', false, false); });
        runGroup('Compose, fill with locked matte', function () { testComposeMatte('Locked', false, true); });
        runGroup('Compose, fill and matte', function () { testComposeMatte('Both', true, false); });
        runGroup('Compose, matte alone', testComposeMatteAlone);
        for (i = 0; i < matteLinks.length; i++) {
            runGroup('Compose, matte links, ' + matteLinks[i], function () { testComposeMatteLinks(matteLinks[i], false); });
        }
        runGroup('Compose, links before the start', function () { testComposeUnseenLinks(-60, -20); });
        runGroup('Compose, links after the end', function () { testComposeUnseenLinks(300, 340); });
        runGroup('Compose, matte links, locked matte', function () { testComposeMatteLinks('matte follows', true); });
        runGroup('Compose, shared matte', testComposeSharedMatte);
        runGroup('Compose, shared matte with a parent', testComposeSharedMatteParent);
        runGroup('Compose, layer linked to a matte, matte follows its layer', function () { testComposeMatteChild('layer', 30); });
        runGroup('Compose, layer linked to a matte, earlier current time', function () { testComposeMatteChild('layer', 0); });
        runGroup('Compose, layer linked to a matte, matte has a parent', function () { testComposeMatteChild('parent', 30); });
        runGroup('Compose, moving layer with a linked matte', function () { testComposeMovingMatte('layer'); });
        runGroup('Compose, moving matte', function () { testComposeMovingMatte('matte'); });
        runGroup('Compose, layer linked to its moving matte', function () { testComposeMovingMatte('chain'); });
        runGroup('Compose, moving layer that is not shown', testComposeHiddenMove);
        runGroup('Compose, unequal scale', testComposeUnequalScale);
        runGroup('Compose, displaced children', testComposeDisplacedChildren);
        runGroup('Compose, leftover mattes', testComposeLeftoverMatte);
        runGroup('Compose, links of a clip with 23.976 fps in 24 fps', function () { testComposeRateLinks(24, 23.976); });
        runGroup('Compose, links of a clip with 30 fps in 23.976 fps', function () { testComposeRateLinks(23.976, 30); });
        runGroup('Compose, collapsed transformations', testComposeCollapsed);
        runGroup('Compose, layer that is displaced twice', testComposeReportedOnce);
        runGroup('Compose, expressions that use the parent', testComposeParentExpressions);
        runGroup('Compose, sound of a moved matte', testComposeMovedMatteSound);
        runGroup('Compose, reported mattes', testComposeReportedMattes);
        runGroup('Compose, reported matte parent', testComposeReportedMatteParent);
        runGroup('Compose, reported parents', testComposeReportedParents);
        runGroup('Compose, reported separation', testComposeReportedSeparation);
        runGroup('Compose, reported displacement', testComposeReportedDisplacement);
        runGroup('Compose, reported cropping', testComposeReportedCropping);
        runGroup('Compose, avoided cropping', testComposeAvoidedCropping);
        runGroup('Compose, reported expressions', testComposeReportedDependence);
        runGroup('Compose, reported mattes and effect sources', testComposeReportedSources);
        runGroup('Compose, effect that refers to a layer', testComposeEffectReference);
        runGroup('Compose, effect that refers to a layer with the same name', testComposeTwin);
        runGroup('Compose, visible and soloed matte', testComposeVisibleMatte);
        runGroup('Compose, reported 3D layers', testComposeReportedSpace);
        runGroup('Compose, 3D child and camera', testComposeSpatialChild);
        runGroup('Compose, place of a detached layer', testComposeDetachedPlace);
        runGroup('Compose, three hours', testComposeLongest);
        runGroup('Compose, too long', testComposeTooLong);
        runGroup('Compose, many layers', testComposeManyLayers);

        for (i = 0; i < labels.length; i++) {
            runGroup('Add, ' + labels[i] + ', 25 fps', function () { testAdd(labels[i], 25); });
            runGroup('Add, ' + labels[i] + ', 29.97 fps', function () { testAdd(labels[i], 29.97); });
        }
        runGroup('Add, text position', testAddTextPosition);
        runGroup('Add, times', testAddTimes);
        runGroup('Add, batch position', testAddBatchPosition);
        runGroup('Add, replaced parent', testAddReplacesParent);
        runGroup('Add, parent of every layer type', testAddParentTypes);
        runGroup('Add, other layers', testAddLeavesOthers);
        runGroup('Add, closed composition', testAddToClosedComposition);
        for (i = 0; i < frameRates.length; i++) {
            runGroup('Add, frame steps, ' + frameRates[i] + ' fps', function () { testFrameSteps(frameRates[i]); });
        }
        runGroup('Add, between two frames', function () { testAddBetweenFrames(10.4); });
        runGroup('Add, shortly before a frame', function () { testAddBetweenFrames(9.97); });
        runGroup('Add, Camera', function () { testCameraAndLight('Camera'); });
        runGroup('Add, Light', function () { testCameraAndLight('Light'); });
        runGroup('Add, native command, copies', function () { testNativeCommand('Null Object', 'Camera'); });
        runGroup('Add, native command, solids', function () { testNativeCommand('Adjustment Layer', 'Solid'); });
        runGroup('Add, adjustment command', testAdjustmentCommand);
        runGroup('Add, cancelled dialog', testCancelledDialog);
        runGroup('Add, failed command', testFailedCommand);
        runGroup('Add, track matte', testAddWithMatte);

        runGroup('Center, layer types', testCenterTypes);
        runGroup('Center, linked layer', function () { testCenterParents(false); });
        runGroup('Center, layer with its parents', function () { testCenterParents(true); });
        runGroup('Center, keyframes', function () { testCenterKeyframes(25, false, false); });
        runGroup('Center, on a keyframe', function () { testCenterKeyframes(40, false, false); });
        runGroup('Center, keyframes with separate dimensions', function () { testCenterKeyframes(25, true, false); });
        runGroup('Center, keyframes of a linked layer', function () { testCenterKeyframes(25, false, true); });
        runGroup('Center, expressions', testCenterExpressions);
        runGroup('Center, 3D layers', testCenter3D);
        runGroup('Center, cameras and lights', testCenterCameras);
        runGroup('Center, moving camera', function () { testCenterMovingCamera(false); });
        runGroup('Center, moving camera with separate dimensions', function () { testCenterMovingCamera(true); });
        runGroup('Center, ambient light', testCenterAmbient);
        runGroup('Center, linked camera', testCenterLinkedCamera);
        runGroup('Center, 3D layer, camera and light with a 2D parent', testCenterFlatParent);
        runGroup('Center, 2D layer with a turned 3D parent', testCenterTiltedParent);
        runGroup('Center, layer without content', testCenterWithoutContent);
        runGroup('Center, parent without a size', testCenterFailure);
        runGroup('Center, twice', testCenterTwice);
        runGroup('Center, track matte', testCenterMatte);
        runGroup('Numbering', testNumbering);
        runGroup('Numbering, mixed types', testNumberingMixed);
        runGroup('Numbering, rules', testNumberingRules);
        runGroup('Tables', testTables);
        runGroup('Messages', testMessages);
    }

    /* Checks that the project is as it was before the test. */
    function testCleanUp() {
        var remainingIds = getItemIds();
        var id;

        for (id in remainingIds) check('Test items are removed', existingIds[id] === true);
        for (id in existingIds) check('Existing items are kept', remainingIds[id] === true);
        check('Items', true);
    }

    function showReport(seconds) {
        var lines = [];
        var checkCount = 0;
        var failureCount = 0;

        for (var i = 0; i < results.length; i++) {
            var result = results[i];
            var status = 'PASS  ';
            if (result.failures.length > 0) {
                status = 'FAIL  ';
            } else if (result.count === 0) {
                status = 'SKIP  ';
            }

            checkCount += result.count;
            failureCount += result.failures.length;
            lines.push(status + result.name + ' (' + result.count + '), ' + result.seconds.toFixed(1) + ' s' + (result.note ? ', ' + result.note : ''));
            for (var j = 0; j < result.failures.length; j++) lines.push('      ' + result.failures[j]);
        }

        var summary = [
            'After Effects: ' + app.version,
            'Passed: ' + (checkCount - failureCount),
            'Failed: ' + failureCount,
            'Seconds: ' + seconds
        ];
        var dialog = new Window('dialog', TITLE);
        var report = dialog.add('edittext', undefined, summary.concat('', lines).join('\n'), { multiline: true, scrolling: true });
        report.preferredSize = [640, 480];
        dialog.add('button', undefined, 'Close', { name: 'ok' });
        dialog.show();
    }

    function runTest() {
        var question = 'This project is not empty. The test adds its own items and removes only those at the end.\n\nContinue?';
        if (app.project.numItems > 0 && !confirm(question, true, TITLE)) return;

        layero = loadLayero();
        if (!layero) return;

        var startTime = getSeconds();
        var previousItem = app.project.activeItem;
        existingIds = getItemIds();

        app.beginUndoGroup(TITLE);
        try {
            runAllGroups();
            runGroup('Clean-up', testCleanUp);
        } finally {
            app.endUndoGroup();
        }

        if (previousItem instanceof CompItem) previousItem.openInViewer();
        showReport(Math.round(getSeconds() - startTime));
    }

    runTest();

})();
