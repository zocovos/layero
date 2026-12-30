/*
    Layero
    Panel for Adobe After Effects that creates, centers and pre-composes layers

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
    How this file is organized

    1. Settings: tables and limits. The panel and the messages are built from these tables, so most
       extensions only need a new entry there and a function that does the work:
           LAYER_TYPES       a new type of layer
           ADD_OPTIONS       a new checkbox
           ACTIONS           a new button
           OUTER_SWITCHES    a layer switch that Compose keeps outside
           CENTER_WARNINGS   a new reason to report a layer after Center
           COMPOSE_WARNINGS  a new reason to report a layer after Compose
    2. Helpers: general ones, reports, then layers, time, track mattes, values, parents,
       and places.
    3. Add: names, layer creation, and the placement of new layers.
    4. Center: the calculation of places, and the change of the layers.
    5. Compose: one section for each of its steps. The last section puts them together.
    6. User interface.

    Test.jsx checks all of this in After Effects. Run it after every change.
*/

(function (hostObject) {

    /* ---------- Settings ---------- */

    var PRODUCT_NAME = 'Layero';
    var PRODUCT_VERSION = '1.0';

    /* Layer types, in the order shown in the panel.
       label:         text of the radio button
       layerName:     default base name of new layers
       create:        makes one layer
       dialogCommand: ID of the native command that makes the first layer through its own dialog
       createCopy:    makes each further layer from the one made in the dialog
       A type has either create, or dialogCommand and createCopy. */
    var LAYER_TYPES = [
        { label: 'Adjustment', layerName: 'Adjustment Layer', create: createAdjustment },
        { label: 'Camera', layerName: 'Camera', dialogCommand: 2564, createCopy: duplicateLayer },
        { label: 'Light', layerName: 'Light', dialogCommand: 2563, createCopy: duplicateLayer },
        { label: 'Null Object', layerName: 'Null', create: createNull },
        { label: 'Shape', layerName: 'Shape Layer', create: createShape },
        { label: 'Solid', layerName: 'Solid', dialogCommand: 2038, createCopy: createMatchingSolid },
        { label: 'Text', layerName: 'Text', create: createText }
    ];

    /* Options of Add, in the order shown in the panel.
       key:     name of the option in the code
       label:   text of the checkbox
       helpTip: explanation of the checkbox
       apply:   changes a new layer and the selected layers that it belongs to. It is only called when the
                option is on. An option without this function decides where new layers go, which happens
                in getPlacements */
    var ADD_OPTIONS = [
        { key: 'threeD', label: '3D', helpTip: 'Makes the new layer 3D. For a Camera or Light, makes the selected layers 3D.', apply: applyThreeD },
        { key: 'batch', label: 'Batch', helpTip: 'Adds one layer for the whole selection.' },
        { key: 'frame', label: 'Frame', helpTip: 'Adds a one-frame layer and moves to the next frame.' },
        { key: 'parent', label: 'Parent', helpTip: 'Parents the selected layers to the new layer.', apply: applyParent }
    ];

    /* Buttons, in the order shown in the panel.
       label:   text of the button
       helpTip: explanation of the button
       run:     is called with the chosen layer type and the values of the options, by their keys
       isWide:  whether the button is below everything else, as wide as the panel content. The others are
                below the options */
    var ACTIONS = [
        { label: 'Center', helpTip: 'Centers each selected layer in the composition, with its anchor point in the middle.', run: handleCenter },
        { label: 'Compose', helpTip: 'Pre-composes each selected layer separately.', run: handleCompose },
        { label: 'Add', helpTip: 'Adds a new layer above each selected layer.', run: handleAdd, isWide: true }
    ];

    /* Switches that decide how a layer works together with the other layers of its composition.
       Compose keeps them on the layer that stays there.
       neutralValue: the value at which the switch has no effect
       needsPicture: whether only layers with a picture have the switch */
    var OUTER_SWITCHES = [
        { name: 'blendingMode', neutralValue: BlendingMode.NORMAL, needsPicture: true },
        { name: 'preserveTransparency', neutralValue: false, needsPicture: true },
        { name: 'guideLayer', neutralValue: false, needsPicture: true },
        { name: 'solo', neutralValue: false, needsPicture: false },
        { name: 'enabled', neutralValue: true, needsPicture: true }
    ];

    /* Reasons to report a layer after Center, in the order shown in the message.
       key:     name of the list in the report of centerLayers
       text:    the line above the names of the layers
       applies: tells from the result of centerLayer whether to report the layer */
    var CENTER_WARNINGS = [
        {
            key: 'placelessNames',
            text: 'These layers have no position, so they cannot be centered:',
            applies: function (result) { return !result.hasPlace; }
        },
        {
            key: 'overriddenNames',
            text: 'The expressions for the anchor point or the position of these layers were turned off, because they kept the layers away from the center:',
            applies: function (result) { return result.isOverridden; }
        },
        {
            key: 'failedNames',
            text: 'A parent, such as one that is scaled to zero, keeps these layers away from the center:',
            applies: function (result) { return result.hasPlace && !result.isCentered; }
        }
    ];

    /* Reasons why a layer may look different after Compose, in the order shown in the message.
       key:     name of the list in the report of composeLayers
       text:    the line above the names of the layers
       applies: tells from the facts about a composed layer whether to report it. See composeLayer for
                these facts */
    var COMPOSE_WARNINGS = [
        {
            key: 'parentNames',
            text: 'The motion of these layers is now inside their compositions. The layers linked to them no longer follow it:',
            applies: function (facts) { return facts.hasLostFollowers; }
        },
        {
            key: 'matteNames',
            text: 'The track mattes of these layers now also follow the parent of their layer:',
            applies: function (facts) { return facts.links.carriesMatte; }
        },
        {
            key: 'detachedNames',
            text: 'These layers or their track mattes no longer follow their parent:',
            applies: function (facts) { return facts.links.losesParent; }
        },
        {
            key: 'displacedNames',
            text: 'These layers or their track mattes may have moved, because of an expression or the scale of their parent:',
            applies: function (facts) { return facts.isDisplaced; }
        },
        {
            key: 'croppedNames',
            text: 'The new compositions cut off a part of these layers that their parent moves into the frame:',
            applies: function (facts) { return facts.showsPicture && facts.links.isCropped; }
        },
        {
            key: 'enlargedNames',
            text: 'Their parent enlarges these layers after they are drawn, so they may look less sharp:',
            applies: function (facts) { return facts.showsPicture && facts.links.isEnlarged; }
        },
        {
            key: 'dependentNames',
            text: 'The expressions or effects of these layers or their track mattes give another result now, because they depend on the time or on other layers:',
            applies: function (facts) { return facts.showsPicture && facts.isAltered; }
        },
        {
            key: 'isolatedNames',
            text: 'These adjustment layers, cameras or lights no longer affect other layers:',
            applies: function (facts) { return facts.isIsolated; }
        },
        {
            key: 'spatialNames',
            text: 'These layers no longer share a 3D space with the cameras, lights and other 3D layers:',
            applies: function (facts) { return facts.sharesSpace; }
        }
    ];

    /* ID of the native Adjustment Layer command, used when its menu name is not found. */
    var ADJUSTMENT_COMMAND = 2279;

    /* The part of a frame that counts as rounding, such as at frame rates like 29.97. Rounding errors grow
       with the time, so the tolerance does as well: from the smallest one, by the growth with every frame,
       up to the largest one. It must stay small at early frames: after a change of the frame rate from
       23.976 to 24, the first frame ends only 0.001 frames late, but this is not rounding. */
    var MIN_FRAME_TOLERANCE = 0.0005;
    var MAX_FRAME_TOLERANCE = 0.01;
    var FRAME_TOLERANCE_GROWTH = 0.0000001;

    /* Longest duration of a composition, in seconds. */
    var MAX_DURATION = 10800;

    /* How many frames of a layer Compose examines at most: to follow a moving parent, and to compare
       places and the results of expressions. */
    var MAX_PARENT_SAMPLES = 20;
    var MAX_RESULT_SAMPLES = 5;

    /* Comment of a layer while it is moved into its new composition. */
    var COMPOSED_MARK = PRODUCT_NAME + ': composed layer';

    /* Smallest usable area factor of a parent, which is 1% of the width and the height. A layer that
       is scaled down further cannot be separated from its parent without losing its size. */
    var MIN_AREA_FACTOR = 0.0001;

    /* How much a parent can enlarge the area of a layer before the layer counts as less sharp. */
    var MAX_ENLARGEMENT = 1.2;

    /* Differences between values that Center does not have to correct. */
    var VALUE_TOLERANCE = 0.0001;

    /* How far Center moves a layer to find out how its place depends on its position, in pixels. */
    var MEASURED_DISTANCE = 100;

    /* Limits that keep a message with layer names small enough for the screen. The first one is
       for the whole message, so several lists share it. */
    var MAX_LISTED_NAMES = 20;
    var MAX_NAME_LENGTH = 60;

    /* Height of the buttons, in pixels. */
    var BUTTON_HEIGHT = 30;


    /* ---------- Helpers: general ---------- */

    /* Copies properties onto a ScriptUI window, container or control, and returns it. */
    function configure(control, properties) {
        for (var propertyName in properties) {
            if (properties.hasOwnProperty(propertyName)) {
                control[propertyName] = properties[propertyName];
            }
        }
        return control;
    }

    /* Shows a message in the native alert window, with an error icon for failures. */
    function showNotice(message, isFailure) {
        alert(message, PRODUCT_NAME, isFailure === true);
    }

    /* Returns the text of an error, without the line number. */
    function getErrorText(error) {
        return String((error && error.message) || error || 'Unknown error');
    }

    /* Returns the text of an error with its line number, to find its cause. */
    function getErrorDetails(error) {
        return getErrorText(error) + (error && error.line ? ' (line ' + error.line + ')' : '');
    }

    /* Returns the versions that a report about an error needs. */
    function getVersionText() {
        return PRODUCT_NAME + ' ' + PRODUCT_VERSION + ', After Effects ' + app.version;
    }

    /* Returns the advice how to take back a step. */
    function getUndoText(stepName) {
        return 'choose Edit > Undo ' + PRODUCT_NAME + ': ' + stepName + '.';
    }

    /* Shortens a long name for a message. A text layer can be named after its whole text. */
    function shortenName(name) {
        return (name.length > MAX_NAME_LENGTH) ? name.substring(0, MAX_NAME_LENGTH) + '...' : name;
    }

    /* Returns an error that also tells which layer it is about. The line number is kept. */
    function addLayerToError(layerName, error) {
        return {
            message: 'Layer "' + shortenName(layerName) + '": ' + getErrorText(error),
            line: error ? error.line : undefined
        };
    }

    /* Returns the names one below the other. A list longer than the limit is shortened. */
    function listNames(names, limit) {
        var listedCount = Math.min(names.length, limit);
        var text = '';

        for (var i = 0; i < listedCount; i++) text += '\n- ' + shortenName(names[i]);
        if (names.length > listedCount) text += '\n- and ' + (names.length - listedCount) + ' more';
        return text;
    }

    /* Returns the active composition. Tells the user and returns null when there is none. */
    function requireComposition() {
        if (app.project.activeItem instanceof CompItem) return app.project.activeItem;

        /* Another item is active, such as footage in the Project panel. The composition that is
           open in the viewer is used instead. */
        var viewer = app.activeViewer;
        if (viewer && viewer.type === ViewerType.VIEWER_COMPOSITION) {
            viewer.setActive();
            if (app.project.activeItem instanceof CompItem) return app.project.activeItem;
        }

        showNotice('Open or select a composition first.');
        return null;
    }

    /* Runs an action as a single undo step. A failure is reported after the step is closed.
       Changes made before the failure stay, so the message tells how to take them back. */
    function runAsUndoStep(stepName, action) {
        var failureMessage = '';

        app.beginUndoGroup(PRODUCT_NAME + ': ' + stepName);
        try {
            action();
        } catch (error) {
            failureMessage = stepName + ' could not be completed.\n\n' + getErrorDetails(error) +
                '\n\nIf anything has changed, ' + getUndoText(stepName) + '\n\n' + getVersionText();
        } finally {
            app.endUndoGroup();
        }

        if (failureMessage) showNotice(failureMessage, true);
    }


    /* ---------- Helpers: reports ---------- */

    /* Returns a report without any names. It has one list for each entry of a table with warnings, and in
       addition:
       errors: the errors that did not stop the action. Each has a text and the names of its layers */
    function createReport(warnings) {
        var report = { errors: [] };
        for (var i = 0; i < warnings.length; i++) report[warnings[i].key] = [];
        return report;
    }

    /* Adds names to a list, but every name only once. A layer can be displaced several times, when several
       of the layers around it are composed. */
    function addToList(list, names) {
        for (var i = 0; i < names.length; i++) {
            var isListed = false;
            for (var j = 0; j < list.length; j++) {
                if (list[j] === names[i]) isListed = true;
            }
            if (!isListed) list.push(names[i]);
        }
    }

    /* Adds a layer to the lists of a report for which the facts about it apply. */
    function reportLayer(report, warnings, layerName, facts) {
        for (var i = 0; i < warnings.length; i++) {
            if (warnings[i].applies(facts)) addToList(report[warnings[i].key], [layerName]);
        }
    }

    /* Adds a layer to the errors of a report. Layers with the same error share one entry. */
    function reportError(report, layerName, error) {
        var text = getErrorDetails(error);

        for (var i = 0; i < report.errors.length; i++) {
            if (report.errors[i].text === text) {
                addToList(report.errors[i].names, [layerName]);
                return;
            }
        }
        report.errors.push({ text: text, names: [layerName] });
    }

    /* Returns the message about the layers in a report, or an empty text when there are none. Errors come
       first, because they matter most. */
    function getNotice(stepName, warnings, report) {
        var lists = [];
        var notice = '';
        var i;

        for (i = 0; i < report.errors.length; i++) {
            lists.push({ text: 'An error stopped ' + stepName + ' at these layers:', names: report.errors[i].names, reason: report.errors[i].text });
        }
        for (i = 0; i < warnings.length; i++) {
            if (report[warnings[i].key].length > 0) lists.push({ text: warnings[i].text, names: report[warnings[i].key] });
        }
        if (lists.length === 0) return '';

        var nameLimit = Math.max(Math.floor(MAX_LISTED_NAMES / lists.length), 1);
        for (i = 0; i < lists.length; i++) {
            notice += lists[i].text + listNames(lists[i].names, nameLimit) + (lists[i].reason ? '\nReason: ' + lists[i].reason : '') + '\n\n';
        }
        notice += 'Check the result. To go back, ' + getUndoText(stepName);
        return (report.errors.length > 0) ? notice + '\n\n' + getVersionText() : notice;
    }


    /* ---------- Helpers: layers ---------- */

    /* Makes the given layers the only selected ones. */
    function selectOnly(composition, layers) {
        var previousSelection = composition.selectedLayers;
        var i;

        for (i = 0; i < previousSelection.length; i++) previousSelection[i].selected = false;
        for (i = 0; i < layers.length; i++) layers[i].selected = true;
    }

    /* Changes one attribute of a layer. A locked layer is unlocked for that and locked again. */
    function setAttribute(layer, name, value) {
        var isLocked = layer.locked;

        layer.locked = false;
        layer[name] = value;
        layer.locked = isLocked;
    }

    /* Compares two layers of the same composition. Either one can be null. After Effects may
       return a new object for the same layer, so the objects themselves are not compared. */
    function isSameLayer(firstLayer, secondLayer) {
        if (!firstLayer || !secondLayer) return !firstLayer && !secondLayer;
        return firstLayer.index === secondLayer.index;
    }

    /* Tells whether a layer is still in the composition. Accessing a layer that was moved to
       another composition throws an error. */
    function isInComposition(layer, composition) {
        try {
            return layer.containingComp.id === composition.id;
        } catch (error) {
            return false;
        }
    }

    function isCameraOrLight(layer) {
        return (layer instanceof CameraLayer) || (layer instanceof LightLayer);
    }

    /* An ambient light has no position. Only lights have a type: After Effects gives an error when it is
       read from another layer. */
    function isAmbientLight(layer) {
        return (layer instanceof LightLayer) && layer.lightType === LightType.AMBIENT;
    }

    /* Audio-only layers have no transform, so they cannot have a parent either. After Effects also says
       that cameras and lights have no video, but they do have a transform. */
    function isAudioOnly(layer) {
        return !isCameraOrLight(layer) && layer.hasVideo === false;
    }

    /* Tells whether a layer has a picture of its own, and with it the switches for 3D and blending. */
    function hasPicture(layer) {
        return !isCameraOrLight(layer) && !isAudioOnly(layer);
    }

    function isAdjustment(layer) {
        return hasPicture(layer) && layer.adjustmentLayer;
    }

    function is2D(layer) {
        return !isCameraOrLight(layer) && !layer.threeDLayer;
    }

    /* Turns on the 3D switch of a layer that has one. */
    function enable3D(layer) {
        if (hasPicture(layer) && !layer.threeDLayer) layer.threeDLayer = true;
    }


    /* ---------- Helpers: time ---------- */

    /* Returns the time span of a layer. A time-reversed layer reports an in point later than
       its out point, so the two are put in order. */
    function getTimeSpan(layer) {
        return {
            start: Math.min(layer.inPoint, layer.outPoint),
            end: Math.max(layer.inPoint, layer.outPoint)
        };
    }

    /* The in point must be set first: After Effects may shift the out point with it. */
    function setTimeSpan(layer, timeSpan) {
        layer.inPoint = timeSpan.start;
        layer.outPoint = timeSpan.end;
    }

    /* Returns the part of a frame that counts as rounding at the given number of frames. */
    function getFrameTolerance(frameCount) {
        return Math.min(MIN_FRAME_TOLERANCE + Math.abs(frameCount) * FRAME_TOLERANCE_GROWTH, MAX_FRAME_TOLERANCE);
    }

    /* Returns how many frames a duration needs. A frame that is only partly filled counts as well. */
    function countFrames(duration, frameDuration) {
        var frameCount = duration / frameDuration;
        return Math.ceil(frameCount - getFrameTolerance(frameCount));
    }

    /* Returns the number of the frame that the current time belongs to. The time can be between two
       frames, such as after a change of the frame rate, or when After Effects keeps it the same as in a
       related composition with another frame rate. */
    function getCurrentFrame(composition) {
        var frame = composition.time / composition.frameDuration;
        return Math.floor(frame + getFrameTolerance(frame));
    }

    /* Returns the time span of the frames that show a layer. A layer can start or end between two
       frames, such as after a change of the frame rate. Then the frame in which it starts only counts
       when After Effects already shows the layer there.
       start, end:   the whole frames
       contentStart: the time that belongs to the beginning of the first frame. Apart from rounding, it is
                     the same as the start. When the layer starts there, it is exactly its in point, so
                     that rounding cannot leave the first frame of a new composition empty */
    function getFrameSpan(composition, layer) {
        var frameDuration = composition.frameDuration;
        var timeSpan = getTimeSpan(layer);
        var startFrame = timeSpan.start / frameDuration;
        var tolerance = getFrameTolerance(startFrame);
        var firstFrame = Math.floor(startFrame + tolerance);
        var endFrame = Math.max(countFrames(timeSpan.end, frameDuration), firstFrame + 1);
        var startsLate = startFrame - firstFrame > tolerance;

        if (startsLate && firstFrame + 1 < endFrame && !layer.activeAtTime((firstFrame + tolerance / 2) * frameDuration)) firstFrame++;
        var start = firstFrame * frameDuration;
        return { start: start, end: endFrame * frameDuration, contentStart: startsLate ? start : timeSpan.start };
    }

    /* Returns the times of the first and the last frame at which a layer is shown. A layer can be
       completely before or after the composition. Then isShown is false, and the times are those of
       the whole composition. Half a frame of tolerance absorbs rounding. */
    function getShownRange(composition, timeSpan) {
        var start = Math.max(timeSpan.start, 0);
        var end = Math.min(timeSpan.end, composition.duration);
        var isShown = end - start > composition.frameDuration / 2;

        if (!isShown) {
            start = 0;
            end = composition.duration;
        }
        return { isShown: isShown, start: start, end: Math.max(start, end - composition.frameDuration) };
    }

    /* Returns the times of the first and the last frame of a composition. */
    function getWholeRange(composition) {
        return getShownRange(composition, { start: 0, end: composition.duration });
    }

    /* Returns the times of frames that are spread evenly over a range, with its first and last one. */
    function getSampleTimes(composition, range, maxCount) {
        var lastFrame = Math.round((range.end - range.start) / composition.frameDuration);
        var count = Math.min(lastFrame + 1, maxCount);
        var times = [];

        for (var i = 0; i < count; i++) {
            var frame = (count > 1) ? Math.round(i * lastFrame / (count - 1)) : 0;
            times.push(range.start + frame * composition.frameDuration);
        }
        return times;
    }

    /* Tells whether the current time is the given one, apart from rounding. */
    function isAtTime(composition, time) {
        return Math.abs(composition.time - time) <= composition.frameDuration / 1000;
    }

    /* Moves the current time. This is slow in a composition with many layers, so it is only done when
       the time is another one. */
    function goToTime(composition, time) {
        if (!isAtTime(composition, time)) composition.time = time;
    }


    /* ---------- Helpers: track mattes ---------- */

    /* Before After Effects 23, a track matte was always the layer directly above. */
    function isMatteTiedToOrder() {
        return parseFloat(app.version) < 23;
    }

    /* Returns the track matte of a layer, or null when it has none. */
    function getMatteLayer(layer) {
        if (!layer.hasTrackMatte) return null;
        if (!isMatteTiedToOrder()) return layer.trackMatteLayer;
        return (layer.index > 1) ? layer.containingComp.layer(layer.index - 1) : null;
    }

    /* Places a layer directly above another one, without separating that one from its track matte. */
    function placeAbove(layer, anchorLayer) {
        var matteLayer = isMatteTiedToOrder() ? getMatteLayer(anchorLayer) : null;
        layer.moveBefore(matteLayer || anchorLayer);
    }


    /* ---------- Helpers: values ---------- */

    /* Returns the value of a property at a time. A broken expression has no effect, so the value without
       it counts. */
    function getValueAt(property, time) {
        return property.valueAtTime(time, !!property.expressionError);
    }


    /* ---------- Helpers: parents ---------- */

    /* Tells whether a layer has the given one as its parent. Either one can be null. */
    function isLinkedTo(layer, parentLayer) {
        return !!layer && !!layer.parent && isSameLayer(layer.parent, parentLayer);
    }

    /* Returns the layers of the composition that are linked to the given one, without the excluded
       layer. The excluded layer can be null. */
    function getChildren(composition, layer, excludedLayer) {
        var layerCount = composition.numLayers;
        var parentIndex = layer.index;
        var excludedIndex = excludedLayer ? excludedLayer.index : 0;
        var children = [];

        for (var i = 1; i <= layerCount; i++) {
            var child = composition.layer(i);
            var parent = child.parent;
            if (parent && parent.index === parentIndex && i !== excludedIndex) children.push(child);
        }
        return children;
    }

    /* Links layers to a parent, or removes their parent when it is null. The layers stay where they
       are at the given time. May change the current time. */
    function setParentAt(composition, layers, parentLayer, time) {
        if (layers.length === 0) return;

        goToTime(composition, time);
        for (var i = 0; i < layers.length; i++) setAttribute(layers[i], 'parent', parentLayer);
    }

    /* Tells whether a layer moves by its own keyframes or expressions. Opacity does not count,
       because linked layers do not follow it. */
    function hasOwnMotion(layer) {
        var transform = layer.transform;
        if (!transform) return false;

        var propertyCount = transform.numProperties;
        for (var i = 1; i <= propertyCount; i++) {
            var property = transform.property(i);
            if (property.matchName === 'ADBE Opacity') continue;
            if (property.numKeys > 0 || property.expressionEnabled) return true;
        }
        return false;
    }

    /* Tells whether a layer moves, by itself or with a parent. */
    function isMoving(layer) {
        for (var current = layer; current; current = current.parent) {
            if (hasOwnMotion(current)) return true;
        }
        return false;
    }

    /* Returns how much a layer and its parents scale an area at a time. It is 1 without any scaling,
       and 0 when one of them is scaled to zero. The layer can be null. */
    function getAreaFactor(layer, time) {
        var factor = 1;

        for (var current = layer; current; current = current.parent) {
            if (isCameraOrLight(current)) continue;
            var value = getValueAt(current.transform.scale, time);
            factor *= Math.abs(value[0] * value[1]) / 10000;
        }
        return factor;
    }

    /* Tells whether nobody can see where a layer is: it is hidden, no layer uses it as a track matte, and
       no layer is linked to it. */
    function isUnseen(composition, layer) {
        return !layer.enabled && !layer.isTrackMatte && getChildren(composition, layer, null).length === 0;
    }


    /* ---------- Helpers: places ---------- */

    /* Returns the position of a layer at a time, also when it has separate dimensions. */
    function getPositionAt(layer, time) {
        var position = layer.transform.position;
        if (!position.dimensionsSeparated) return getValueAt(position, time);
        return [getValueAt(position.getSeparationFollower(0), time), getValueAt(position.getSeparationFollower(1), time)];
    }

    /* Tells whether a layer only has the transform that carryToParent covers. */
    function hasFlatTransform(layer) {
        return is2D(layer) && layer.autoOrient === AutoOrientType.NO_AUTO_ORIENT;
    }

    /* Returns where points in the space of a layer are in the space of its parent at a time. Without a
       parent, this is the space of the composition. The layer must be a 2D layer that does not turn along
       its path. */
    function carryToParent(points, layer, time) {
        var transform = layer.transform;
        var anchorPoint = getValueAt(transform.anchorPoint, time);
        var position = getPositionAt(layer, time);
        var scale = getValueAt(transform.scale, time);
        var angle = getValueAt(transform.rotation, time) * Math.PI / 180;
        var cosine = Math.cos(angle);
        var sine = Math.sin(angle);
        var places = [];

        for (var i = 0; i < points.length; i++) {
            var x = (points[i][0] - anchorPoint[0]) * scale[0] / 100;
            var y = (points[i][1] - anchorPoint[1]) * scale[1] / 100;
            places.push([position[0] + x * cosine - y * sine, position[1] + x * sine + y * cosine]);
        }
        return places;
    }

    /* Returns where points in the space of a layer appear in its composition at a time. The layer must
       be one that canCalculateCorners allows. */
    function carryPoints(points, layer, time) {
        var places = points;
        for (var current = layer; current; current = current.parent) places = carryToParent(places, current, time);
        return places;
    }

    /* Compares two lists of places. Only the horizontal and vertical part counts. A list without places
       matches everything. */
    function isSamePlace(firstPlaces, secondPlaces) {
        var tolerance = 0.5;
        var count = Math.min(firstPlaces.length, secondPlaces.length);

        for (var i = 0; i < count; i++) {
            if (Math.abs(firstPlaces[i][0] - secondPlaces[i][0]) > tolerance) return false;
            if (Math.abs(firstPlaces[i][1] - secondPlaces[i][1]) > tolerance) return false;
        }
        return true;
    }


    /* ---------- Add: sequential names ---------- */

    /* Returns the names of all layers and solids in the project. */
    function getLayerNames() {
        var project = app.project;
        var itemCount = project.numItems;
        var names = [];

        for (var itemIndex = 1; itemIndex <= itemCount; itemIndex++) {
            var item = project.item(itemIndex);

            if (item instanceof CompItem) {
                var layerCount = item.numLayers;
                for (var layerIndex = 1; layerIndex <= layerCount; layerIndex++) {
                    names.push(item.layer(layerIndex).name);
                }
            } else if ((item instanceof FootageItem) && (item.mainSource instanceof SolidSource)) {
                names.push(item.name);
            }
        }

        return names;
    }

    /* Returns the names of all compositions in the project. */
    function getCompositionNames() {
        var project = app.project;
        var itemCount = project.numItems;
        var names = [];

        for (var itemIndex = 1; itemIndex <= itemCount; itemIndex++) {
            var item = project.item(itemIndex);
            if (item instanceof CompItem) names.push(item.name);
        }

        return names;
    }

    /* Returns the number that follows the highest "<baseName> <number>" among the given names.
       Upper and lower case are treated as equal. */
    function getNextNumber(baseName, names) {
        var prefix = baseName.toLowerCase() + ' ';
        var highestNumber = 0;

        for (var i = 0; i < names.length; i++) {
            var name = names[i].toLowerCase();
            if (name.indexOf(prefix) !== 0) continue;

            var suffix = name.substring(prefix.length);
            if (/^\d{1,15}$/.test(suffix)) highestNumber = Math.max(highestNumber, parseInt(suffix, 10));
        }

        return highestNumber + 1;
    }

    /* Removes a separate number at the end: "Red Solid 3" -> "Red Solid", but "Top10" stays. */
    function removeTrailingNumber(name) {
        return name.replace(/(^|\s+)\d+$/, '').replace(/\s+$/, '');
    }


    /* ---------- Add: layer creation ---------- */

    /* Runs a native command with nothing selected, so the new layer lands on top of the stack.
       Returns that layer, or null when none was created, such as after a cancelled dialog. */
    function createWithCommand(composition, commandId) {
        var layerCountBefore = composition.numLayers;
        selectOnly(composition, []);

        /* A composition selected in the Project panel may not be open, but the command needs it. */
        if (composition.selected) composition.openInViewer();
        app.executeCommand(commandId);

        return (composition.numLayers > layerCountBefore) ? composition.layer(1) : null;
    }

    /* Prefers the native command. Its menu name is not found in a localized After Effects, so the
       known ID is used there. If no layer is added, a comp-sized solid becomes the adjustment layer. */
    function createAdjustment(composition, layerName) {
        var commandId = app.findMenuCommandId('Adjustment Layer') || ADJUSTMENT_COMMAND;
        var layer = null;

        try {
            layer = createWithCommand(composition, commandId);
        } catch (error) {
            /* Handled below: the layer is made without the command. */
        }

        if (!layer) {
            layer = composition.layers.addSolid([1, 1, 1], layerName, composition.width, composition.height, composition.pixelAspect);
            layer.adjustmentLayer = true;
        }
        return layer;
    }

    function createNull(composition) {
        return composition.layers.addNull();
    }

    function createShape(composition) {
        return composition.layers.addShape();
    }

    /* Creates a text layer centered in the composition, with a centered anchor point. */
    function createText(composition, layerName) {
        var layer = composition.layers.addText(layerName);

        try {
            var bounds = layer.sourceRectAtTime(composition.time, false);
            layer.transform.anchorPoint.setValue([bounds.left + bounds.width / 2, bounds.top + bounds.height / 2]);
        } catch (error) {
            /* Older After Effects versions cannot measure text; the default anchor point is kept. */
        }
        layer.transform.position.setValue([composition.width / 2, composition.height / 2]);
        return layer;
    }

    function duplicateLayer(composition, layerName, originalLayer) {
        return originalLayer.duplicate();
    }

    /* Creates another solid with the same settings but its own project item. */
    function createMatchingSolid(composition, layerName, originalLayer) {
        var source = originalLayer.source;
        return composition.layers.addSolid(source.mainSource.color, layerName, source.width, source.height, source.pixelAspect);
    }


    /* ---------- Add ---------- */

    /* Decides where new layers go. Each placement describes one new layer:
       anchorLayer:  the layer it is placed above, or null for the top of the stack
       timeSpan:     its in and out points
       targetLayers: the selected layers that it belongs to. The options can act on them */
    function getPlacements(composition, selection, options) {
        var currentFrame = getCurrentFrame(composition);
        var frameSpan = options.frame
            ? { start: currentFrame * composition.frameDuration, end: (currentFrame + 1) * composition.frameDuration }
            : null;
        var placements = [];
        var i;

        if (selection.length === 0) {
            var workArea = {
                start: composition.workAreaStart,
                end: composition.workAreaStart + composition.workAreaDuration
            };
            return [{ anchorLayer: null, timeSpan: frameSpan || workArea, targetLayers: [] }];
        }

        if (options.batch) {
            var topmostLayer = selection[0];
            var combinedSpan = getTimeSpan(topmostLayer);

            for (i = 1; i < selection.length; i++) {
                var layerSpan = getTimeSpan(selection[i]);
                combinedSpan.start = Math.min(combinedSpan.start, layerSpan.start);
                combinedSpan.end = Math.max(combinedSpan.end, layerSpan.end);
                if (selection[i].index < topmostLayer.index) topmostLayer = selection[i];
            }
            return [{ anchorLayer: topmostLayer, timeSpan: frameSpan || combinedSpan, targetLayers: selection }];
        }

        for (i = 0; i < selection.length; i++) {
            placements.push({
                anchorLayer: selection[i],
                timeSpan: frameSpan || getTimeSpan(selection[i]),
                targetLayers: [selection[i]]
            });
        }
        return placements;
    }

    /* The 3D option. Cameras and lights only affect 3D layers, so their targets become 3D instead. */
    function applyThreeD(layer, targetLayers) {
        enable3D(layer);
        if (!isCameraOrLight(layer)) return;

        for (var i = 0; i < targetLayers.length; i++) enable3D(targetLayers[i]);
    }

    /* The Parent option. The new layer replaces an earlier parent. */
    function applyParent(layer, targetLayers) {
        for (var i = 0; i < targetLayers.length; i++) {
            if (!isAudioOnly(targetLayers[i])) targetLayers[i].parent = layer;
        }
    }

    /* Names and positions a new layer, then applies the options. */
    function setUpLayer(layer, layerName, placement, options) {
        layer.name = layerName;
        if (layer.source) layer.source.name = layerName;

        setTimeSpan(layer, placement.timeSpan);
        if (placement.anchorLayer) placeAbove(layer, placement.anchorLayer);

        for (var i = 0; i < ADD_OPTIONS.length; i++) {
            if (ADD_OPTIONS[i].apply && options[ADD_OPTIONS[i].key]) ADD_OPTIONS[i].apply(layer, placement.targetLayers);
        }
    }

    /* Moves to the next frame, but never past the last one. Half a frame of tolerance absorbs
       floating-point error at frame rates such as 29.97. */
    function stepToNextFrame(composition) {
        var nextTime = (getCurrentFrame(composition) + 1) * composition.frameDuration;
        if (nextTime < composition.duration - composition.frameDuration / 2) composition.time = nextTime;
    }

    /* Creates one layer above every selected layer, a single layer above the whole selection
       (Batch), or a single layer on top when nothing is selected. */
    function addLayers(composition, layerType, options) {
        var selection = composition.selectedLayers;
        var existingNames = getLayerNames();
        var baseName = layerType.layerName;
        var dialogLayer = null;

        if (layerType.dialogCommand) {
            try {
                dialogLayer = createWithCommand(composition, layerType.dialogCommand);
            } finally {
                if (!dialogLayer) selectOnly(composition, selection);
            }
            if (!dialogLayer) return;
            baseName = removeTrailingNumber(dialogLayer.name) || baseName;
        }

        var placements = getPlacements(composition, selection, options);
        var firstNumber = getNextNumber(baseName, existingNames);
        var newLayers = [];

        for (var i = 0; i < placements.length; i++) {
            var layerName = baseName + ' ' + (firstNumber + i);
            var newLayer;

            if (!dialogLayer) {
                newLayer = layerType.create(composition, layerName);
            } else if (i === 0) {
                newLayer = dialogLayer;
            } else {
                newLayer = layerType.createCopy(composition, layerName, dialogLayer);
            }

            setUpLayer(newLayer, layerName, placements[i], options);
            newLayers.push(newLayer);
        }

        selectOnly(composition, newLayers);
        if (options.frame) stepToNextFrame(composition);
    }


    /* ---------- Center: places ---------- */

    /* Adds a temporary layer that calculates places with expressions, because only they can convert places
       between layers in 3D space. A shape layer leaves nothing behind in the project. At the bottom, it
       does not change the order of the other layers. */
    function addProbe(composition) {
        var probe = composition.layers.addShape();
        probe.threeDLayer = true;
        probe.enabled = false;
        probe.moveToEnd();
        return probe;
    }

    /* Returns the expression for a place in the space that the position of a layer uses, which is that of
       its parent.
       worldPlace: expression for this place in the space of the composition. It can use the layer as
                   "target"
       depth:      the depth to use when the place has none. A 2D parent does not change the depth of what
                   is linked to it, so places in its space can come without one
       center:     replaces the horizontal and vertical part of the place, and keeps its depth. Can be null */
    function getPlaceExpression(layer, worldPlace, depth, center) {
        return 'var target = thisComp.layer(' + layer.index + ');\n' +
            'var place = ' + worldPlace + ';\n' +
            'var depth = place.length > 2 ? place[2] : ' + depth + ';\n' +
            'place = [' + (center ? center.join(', ') : 'place[0], place[1]') + ', depth];\n' +
            'if (target.hasParent) place = target.parent.fromWorld(place);\n' +
            '[place[0], place[1], place.length > 2 ? place[2] : depth];';
    }

    /* Returns the expression for a place in the space of the composition. See getPlaceExpression. */
    function getWorldExpression(layer, worldPlace) {
        return 'var target = thisComp.layer(' + layer.index + ');\n' +
            'var place = ' + worldPlace + ';\n' +
            '[place[0], place[1], place.length > 2 ? place[2] : 0];';
    }

    /* Returns the expression for a point in the space of the layer, to use with the functions above. */
    function getPointExpression(point) {
        return 'target.toWorld([' + point.join(', ') + '])';
    }

    /* Returns the results of a place expression at some times. A result is null when the place does not
       exist, such as in the space of a parent that is scaled to zero. */
    function calculatePlaces(probe, expression, times) {
        var position = probe.transform.position;
        var places = [];
        position.expression = expression;

        for (var i = 0; i < times.length; i++) {
            var place = position.valueAtTime(times[i], false);
            var isUsable = !position.expressionError && isFinite(place[0]) && isFinite(place[1]) && isFinite(place[2]);
            places.push(isUsable ? place : null);
        }
        return places;
    }

    /* Returns the bounds of the content of a layer, in the space of the layer. The result is null when
       there is no content, such as in an empty shape layer, or when After Effects cannot measure it. */
    function getContentBounds(layer, time) {
        var bounds;

        try {
            bounds = layer.sourceRectAtTime
                ? layer.sourceRectAtTime(time, false)
                : { left: 0, top: 0, width: layer.width, height: layer.height };
        } catch (error) {
            return null;
        }
        return (bounds.width > 0 || bounds.height > 0) ? bounds : null;
    }

    /* Returns the anchor point that a centered layer needs: the middle of its content. Without measurable
       content, the layer keeps the one that it has. */
    function getCenteredAnchorPoint(layer, time) {
        var bounds = getContentBounds(layer, time);
        if (!bounds) return getValueAt(layer.transform.anchorPoint, time).slice(0, is2D(layer) ? 2 : 3);

        var middle = [bounds.left + bounds.width / 2, bounds.top + bounds.height / 2];
        return is2D(layer) ? middle : middle.concat(0);
    }

    /* Compares a value with the wanted one. The value can have more dimensions, such as that of a 2D layer. */
    function isSameValue(value, wantedValue) {
        if (typeof wantedValue === 'number') return Math.abs(value - wantedValue) < VALUE_TOLERANCE;

        for (var i = 0; i < wantedValue.length; i++) {
            if (Math.abs(value[i] - wantedValue[i]) >= VALUE_TOLERANCE) return false;
        }
        return true;
    }


    /* ---------- Center ---------- */

    /* Tells whether a layer can be moved: a parent that is scaled down to almost nothing has no space for it. */
    function hasUsableParent(layer, time) {
        return !layer.parent || getAreaFactor(layer.parent, time) >= MIN_AREA_FACTOR;
    }

    /* Returns the parts of the position of a layer. With separate dimensions, every part is a property of
       its own.
       property: the property
       getValue: returns the value of the property for a place */
    function getPositionParts(layer) {
        var position = layer.transform.position;
        var dimensionCount = is2D(layer) ? 2 : 3;
        var parts = [];

        function addFollower(dimension) {
            parts.push({
                property: position.getSeparationFollower(dimension),
                getValue: function (place) { return place[dimension]; }
            });
        }

        if (position.dimensionsSeparated) {
            for (var i = 0; i < dimensionCount; i++) addFollower(i);
        } else {
            parts.push({
                property: position,
                getValue: function (place) { return dimensionCount === 2 ? [place[0], place[1]] : [place[0], place[1], place[2]]; }
            });
        }
        return parts;
    }

    /* Returns the depth of the position of a 3D layer, a camera or a light. */
    function getDepth(layer, time) {
        var position = layer.transform.position;
        return position.dimensionsSeparated ? getValueAt(position.getSeparationFollower(2), time) : getValueAt(position, time)[2];
    }

    /* Turns off the expression of a property when it does not give the wanted value. Returns whether this
       was necessary. */
    function turnOffExpression(property, wantedValue, time) {
        if (!property.expressionEnabled || isSameValue(getValueAt(property, time), wantedValue)) return false;
        property.expressionEnabled = false;
        return true;
    }

    /* Gives a property a value at a time. An animated property gets a keyframe there. */
    function setValueAt(property, value, time) {
        if (isSameValue(getValueAt(property, time), value)) return;

        if (property.numKeys > 0) {
            property.setValueAtTime(time, value);
        } else {
            property.setValue(value);
        }
    }

    /* Gives the parts of a position the values for a place. */
    function setPlace(parts, place, time) {
        for (var i = 0; i < parts.length; i++) setValueAt(parts[i].property, parts[i].getValue(place), time);
    }

    /* Returns the values that the position keyframes of a layer need for a new anchor point, so that the
       picture stays where it is at all of them. The keyframe at the given time is left out.
       getProbe: returns the layer from addProbe */
    function getKeptKeyframes(layer, parts, newAnchorPoint, time, getProbe) {
        var keyframes = [];
        var isFlat = hasFlatTransform(layer);
        var expression = getPlaceExpression(layer, getPointExpression(newAnchorPoint), 0, null);

        for (var i = 0; i < parts.length; i++) {
            var property = parts[i].property;
            var times = [];
            var places = [];
            var j;
            if (property.numKeys === 0 || property.expressionEnabled) continue;

            for (j = 1; j <= property.numKeys; j++) times.push(property.keyTime(j));
            if (isFlat) {
                for (j = 0; j < times.length; j++) places.push(carryToParent([newAnchorPoint], layer, times[j])[0]);
            } else {
                places = calculatePlaces(getProbe(), expression, times);
            }
            for (j = 0; j < times.length; j++) {
                if (!places[j] || Math.abs(times[j] - time) < VALUE_TOLERANCE) continue;
                keyframes.push({ property: property, index: j + 1, value: parts[i].getValue(places[j]) });
            }
        }
        return keyframes;
    }

    /* Moves a 2D layer by the distance that is still missing to the center. This is necessary when a parent
       is turned in 3D space, because a 2D layer only follows it in a flat way, which expressions do not
       tell. The place of the layer depends on its position in a linear way, so it is enough to measure it at
       three positions. Returns whether the layer is in the center afterwards.
       place: the position that was calculated */
    function correctPlace(layer, parts, place, anchorPoint, center, time) {
        function measure(x, y) {
            setPlace(parts, [x, y, 0], time);
            return layer.sourcePointToComp(anchorPoint);
        }

        var right = measure(place[0] + MEASURED_DISTANCE, place[1]);
        var below = measure(place[0], place[1] + MEASURED_DISTANCE);
        var current = measure(place[0], place[1]);
        var rightStep = [right[0] - current[0], right[1] - current[1]];
        var belowStep = [below[0] - current[0], below[1] - current[1]];
        var missing = [center[0] - current[0], center[1] - current[1]];
        var area = rightStep[0] * belowStep[1] - rightStep[1] * belowStep[0];

        /* The parent leaves the layer no space to move, such as one that is seen from the side. */
        if (Math.abs(area) < MIN_AREA_FACTOR * MEASURED_DISTANCE * MEASURED_DISTANCE) return false;

        var x = place[0] + (missing[0] * belowStep[1] - missing[1] * belowStep[0]) / area * MEASURED_DISTANCE;
        var y = place[1] + (missing[1] * rightStep[0] - missing[0] * rightStep[1]) / area * MEASURED_DISTANCE;
        return isSamePlace([measure(x, y)], [center]);
    }

    /* Tells whether a place that a parent can change is in the center of the composition.
       worldPlace: see getPlaceExpression */
    function isPlaceCentered(layer, worldPlace, center, time, getProbe) {
        var place = calculatePlaces(getProbe(), getWorldExpression(layer, worldPlace), [time])[0];
        return !!place && isSamePlace([place], [center]);
    }

    /* Centers a layer with a picture. Its anchor point moves to the middle of the content first. The depth
       of a 3D layer stays the same. See centerLayer for the result. */
    function centerPicture(composition, layer, center, getProbe) {
        var time = composition.time;
        var isFlat = is2D(layer);
        var anchorPoint = layer.transform.anchorPoint;
        var newAnchorPoint = getCenteredAnchorPoint(layer, time);
        var hasNewAnchorPoint = !isSameValue(getValueAt(anchorPoint, time), newAnchorPoint);
        var parts = getPositionParts(layer);
        var result = { hasPlace: true, isCentered: false, isOverridden: false };
        var place = [center[0], center[1], 0];
        var i;

        /* Everything is calculated before the first change. Without a parent, only the depth of a turned 3D
           layer has to be calculated. */
        if (!hasUsableParent(layer, time)) return result;
        if (layer.parent || (!isFlat && hasNewAnchorPoint)) {
            place = calculatePlaces(getProbe(), getPlaceExpression(layer, getPointExpression(newAnchorPoint), 0, center), [time])[0];
        } else if (!isFlat) {
            place[2] = getDepth(layer, time);
        }
        if (!place) return result;

        if (hasNewAnchorPoint && turnOffExpression(anchorPoint, newAnchorPoint, time)) result.isOverridden = true;
        for (i = 0; i < parts.length; i++) {
            if (turnOffExpression(parts[i].property, parts[i].getValue(place), time)) result.isOverridden = true;
        }

        var keyframes = (hasNewAnchorPoint && anchorPoint.numKeys === 0) ? getKeptKeyframes(layer, parts, newAnchorPoint, time, getProbe) : [];
        setValueAt(anchorPoint, newAnchorPoint, time);
        for (i = 0; i < keyframes.length; i++) keyframes[i].property.setValueAtKey(keyframes[i].index, keyframes[i].value);
        setPlace(parts, place, time);

        /* The result is measured, because a parent can have an effect that was not calculated. The place of a
           3D layer in the picture also depends on the camera, so its place in space counts. */
        if (!isFlat) {
            result.isCentered = !layer.parent || isPlaceCentered(layer, getPointExpression(newAnchorPoint), center, time, getProbe);
        } else {
            result.isCentered = !layer.sourcePointToComp || isSamePlace([layer.sourcePointToComp(newAnchorPoint)], [center]) ||
                correctPlace(layer, parts, place, newAnchorPoint, center, time);
        }
        return result;
    }

    /* Centers a camera or a light together with its point of interest, so that it looks straight at the
       center. Their depth stays the same. See centerLayer for the result. */
    function centerCameraOrLight(composition, layer, center, getProbe) {
        var time = composition.time;
        var result = { hasPlace: true, isCentered: false, isOverridden: false };

        /* Returns the expression for the place of a property that is in the space of the parent. */
        function getWorldPlace(propertyName) {
            return 'target.parent.toWorld(target.transform.' + propertyName + ')';
        }

        /* Returns the centered place of such a property. */
        function getPlace(propertyName, depth) {
            if (!layer.parent) return [center[0], center[1], depth];
            return calculatePlaces(getProbe(), getPlaceExpression(layer, getWorldPlace(propertyName), depth, center), [time])[0];
        }

        function move(parts, place) {
            for (var i = 0; i < parts.length; i++) {
                if (turnOffExpression(parts[i].property, parts[i].getValue(place), time)) result.isOverridden = true;
            }
            setPlace(parts, place, time);
        }

        var positionParts = getPositionParts(layer);
        result.hasPlace = !isAmbientLight(layer) && positionParts[0].property.canSetExpression;
        if (!result.hasPlace || !hasUsableParent(layer, time)) return result;

        var pointOfInterest = layer.transform.pointOfInterest;
        var hasPointOfInterest = !!pointOfInterest && pointOfInterest.canSetExpression;
        var position = getPlace('position', getDepth(layer, time));
        var target = hasPointOfInterest ? getPlace('pointOfInterest', getValueAt(pointOfInterest, time)[2]) : null;
        if (!position) return result;

        move(positionParts, position);
        if (target) {
            try {
                move([{
                    property: pointOfInterest,
                    getValue: function (place) { return [place[0], place[1], place[2]]; }
                }], target);
            } catch (error) {
                /* After Effects does not allow changes of a point of interest that a type of camera or light
                   does not use, such as a one-node camera. Such a point does not matter. */
            }
        }
        result.isCentered = !layer.parent || isPlaceCentered(layer, getWorldPlace('position'), center, time, getProbe);
        return result;
    }

    /* Centers a layer at the current time. Returns:
       hasPlace:     whether the layer has a position. Layers with only sound and ambient lights have none
       isCentered:   whether the layer is in the center now
       isOverridden: whether an expression had to be turned off */
    function centerLayer(composition, layer, getProbe) {
        var center = [composition.width / 2, composition.height / 2];

        if (isAudioOnly(layer)) return { hasPlace: false, isCentered: false, isOverridden: false };
        if (isCameraOrLight(layer)) return centerCameraOrLight(composition, layer, center, getProbe);
        return centerPicture(composition, layer, center, getProbe);
    }

    /* Returns the layers in an order in which every parent comes before the layers that are linked to it.
       A parent takes them along, so it must be moved first. */
    function sortByParents(layers) {
        var sortedLayers = [];
        var remainingCount = layers.length;

        for (var level = 0; remainingCount > 0; level++) {
            for (var i = 0; i < layers.length; i++) {
                var parentCount = 0;
                for (var parent = layers[i].parent; parent; parent = parent.parent) parentCount++;
                if (parentCount !== level) continue;

                sortedLayers.push(layers[i]);
                remainingCount--;
            }
        }
        return sortedLayers;
    }

    /* Centers every selected layer in the composition at the current time. An error at one layer does not
       keep the others from being centered. Returns a report with the names of the layers that need
       attention. */
    function centerLayers(composition) {
        var selection = composition.selectedLayers;
        var layers = sortByParents(selection);
        var report = createReport(CENTER_WARNINGS);
        var probe = null;

        /* Most layers can be centered without the probe, so it is only added when it is needed. */
        function getProbe() {
            if (!probe) probe = addProbe(composition);
            return probe;
        }

        try {
            for (var i = 0; i < layers.length; i++) {
                try {
                    reportLayer(report, CENTER_WARNINGS, layers[i].name, centerLayer(composition, layers[i], getProbe));
                } catch (error) {
                    reportError(report, layers[i].name, error);
                }
            }
        } finally {
            if (probe) probe.remove();
            selectOnly(composition, selection);
        }
        return report;
    }


    /* ---------- Compose: 3D space ---------- */

    /* Tells whether a layer shows a picture in the 3D space of its composition. Nulls show nothing, and
       adjustment layers only change what is below them. A nested composition with collapsed
       transformations shows its own 3D layers there. */
    function isSpatialPicture(layer) {
        if (!hasPicture(layer) || layer.nullLayer || layer.adjustmentLayer) return false;
        if (layer.threeDLayer) return true;
        return layer.collapseTransformation && (layer.source instanceof CompItem) && getSpatialLayers(layer.source).length > 0;
    }

    /* Returns the position and the time span of every visible layer that takes part in the 3D space
       of the composition. */
    function getSpatialLayers(composition) {
        var layerCount = composition.numLayers;
        var spatialLayers = [];

        for (var i = 1; i <= layerCount; i++) {
            var layer = composition.layer(i);
            if (layer.enabled && (isCameraOrLight(layer) || isSpatialPicture(layer))) {
                spatialLayers.push({ index: i, timeSpan: getTimeSpan(layer) });
            }
        }
        return spatialLayers;
    }

    /* Tells whether a layer is shown in 3D space together with another layer from getSpatialLayers. */
    function isSharingSpace(composition, layer, spatialLayers) {
        if (!isSpatialPicture(layer)) return false;

        var timeSpan = getTimeSpan(layer);
        for (var i = 0; i < spatialLayers.length; i++) {
            if (spatialLayers[i].index === layer.index) continue;

            var otherSpan = spatialLayers[i].timeSpan;
            var sharedTime = Math.min(timeSpan.end, otherSpan.end) - Math.max(timeSpan.start, otherSpan.start);
            if (sharedTime > composition.frameDuration / 2) return true;
        }
        return false;
    }


    /* ---------- Compose: places of layers ---------- */

    /* Returns the corners of the picture of a layer in the space of the layer, row by row. */
    function getSourceCorners(layer, time) {
        var bounds = layer.sourceRectAtTime(time, true);
        var right = bounds.left + bounds.width;
        var bottom = bounds.top + bounds.height;
        return [[bounds.left, bounds.top], [right, bounds.top], [bounds.left, bottom], [right, bottom]];
    }

    /* Returns where the corners of a layer appear in the composition at the current time. Older
       After Effects versions cannot measure this, so the result is empty there. */
    function getCorners(composition, layer) {
        if (!layer.sourcePointToComp || !layer.sourceRectAtTime) return [];

        var corners = getSourceCorners(layer, composition.time);
        for (var i = 0; i < corners.length; i++) corners[i] = layer.sourcePointToComp(corners[i]);
        return corners;
    }

    /* Calculates the result of getCorners for any time, without moving the current time. Only use it
       when canCalculateCorners allows it. */
    function calculateCorners(layer, time) {
        return carryPoints(getSourceCorners(layer, time), layer, time);
    }

    /* Tells whether calculateCorners and carryPoints work for a layer. The calculation does not cover 3D and layers
       that turn along their path. As a safeguard, After Effects must give the same result at the
       current time. */
    function canCalculateCorners(composition, layer) {
        for (var current = layer; current; current = current.parent) {
            if (!hasFlatTransform(current)) return false;
        }

        var corners = getCorners(composition, layer);
        try {
            return corners.length > 0 && isSamePlace(corners, calculateCorners(layer, composition.time));
        } catch (error) {
            /* A value cannot be read, so After Effects has to measure the corners at each time. */
            return false;
        }
    }

    /* Returns the corners of a layer at a time. May change the current time. The result is empty when the
       composition cannot show exactly this time, because its frames are at other times.
       isCalculable: the result of canCalculateCorners */
    function getCornersAt(composition, layer, time, isCalculable) {
        if (isCalculable) return calculateCorners(layer, time);

        goToTime(composition, time);
        return isAtTime(composition, time) ? getCorners(composition, layer) : [];
    }

    /* Returns the corners of a layer at some times, to compare them later with isInPlace. The result is
       empty for a 3D layer, because its place also depends on the camera. May change the current time. */
    function getPlaces(composition, layer, times, isCalculable) {
        var places = [];
        if (!is2D(layer)) return places;

        for (var i = 0; i < times.length; i++) {
            places.push({ time: times[i], corners: getCornersAt(composition, layer, times[i], isCalculable) });
        }
        return places;
    }

    /* Tells whether a layer is still where getPlaces found it.
       outerLayer: the layer that shows the composition of the layer, or null when the layer is still in
                   the original composition */
    function isInPlace(layer, outerLayer, places, isCalculable) {
        for (var i = 0; i < places.length; i++) {
            var time = places[i].time;
            var corners = getCornersAt(layer.containingComp, layer, outerLayer ? time - outerLayer.startTime : time, isCalculable);

            if (outerLayer && isCalculable) {
                corners = carryPoints(corners, outerLayer, time);
            } else if (outerLayer) {
                goToTime(outerLayer.containingComp, time);
                for (var j = 0; j < corners.length; j++) corners[j] = outerLayer.sourcePointToComp(corners[j]);
            }
            if (!isSamePlace(places[i].corners, corners)) return false;
        }
        return true;
    }


    /* ---------- Compose: visible parts of layers ---------- */

    /* Tells whether all points are inside the frame of the composition. */
    function isInsideFrame(composition, points) {
        var tolerance = 0.5;

        for (var i = 0; i < points.length; i++) {
            if (points[i][0] < -tolerance || points[i][0] > composition.width + tolerance) return false;
            if (points[i][1] < -tolerance || points[i][1] > composition.height + tolerance) return false;
        }
        return true;
    }

    /* Returns the part of a polygon on one side of a straight line.
       points: the points of the polygon. Each has its place in the original composition (outer) and in
               the new one (inner). The line is about the outer places
       axis:   0 for a vertical line, 1 for a horizontal one
       limit:  the position of the line
       side:   1 to keep what is right of the line or below it, -1 for the other side */
    function clipPolygon(points, axis, limit, side) {
        var part = [];

        for (var i = 0; i < points.length; i++) {
            var point = points[i];
            var next = points[(i + 1) % points.length];
            var distance = (point.outer[axis] - limit) * side;
            var nextDistance = (next.outer[axis] - limit) * side;

            if (distance >= 0) part.push(point);
            if (distance * nextDistance < 0) {
                /* The edge crosses the line, so the crossing becomes a new point. */
                var ratio = distance / (distance - nextDistance);
                part.push({ outer: getPointBetween(point.outer, next.outer, ratio), inner: getPointBetween(point.inner, next.inner, ratio) });
            }
        }
        return part;
    }

    /* Returns the point at a part of the way from one point to another: 0 for the first one, 1 for the
       second one. */
    function getPointBetween(firstPoint, secondPoint, ratio) {
        return [
            firstPoint[0] + (secondPoint[0] - firstPoint[0]) * ratio,
            firstPoint[1] + (secondPoint[1] - firstPoint[1]) * ratio
        ];
    }

    /* Returns the part of a layer that is inside the frame of the original composition, as the places
       of its points in the new one. Both parameters are results of getCorners. */
    function getVisiblePart(composition, outerCorners, innerCorners) {
        /* The corners are listed row by row, but a polygon needs them in a circle. */
        var order = [0, 1, 3, 2];
        var points = [];
        var places = [];
        var i;

        for (i = 0; i < outerCorners.length; i++) points.push({ outer: outerCorners[order[i]], inner: innerCorners[order[i]] });
        points = clipPolygon(points, 0, 0, 1);
        points = clipPolygon(points, 0, composition.width, -1);
        points = clipPolygon(points, 1, 0, 1);
        points = clipPolygon(points, 1, composition.height, -1);

        for (i = 0; i < points.length; i++) places.push(points[i].inner);
        return places;
    }

    /* Tells whether the new composition cuts off a part of a layer that was visible before. Must be
       called after the parent was removed. May change the current time.
       results: what examineTimes returned for the layer when it still had its parent */
    function isCutOff(composition, layer, results) {
        var isCalculable = canCalculateCorners(composition, layer);

        for (var i = 0; i < results.length; i++) {
            var corners = getCornersAt(composition, layer, results[i].time, isCalculable);
            var visiblePart = getVisiblePart(composition, results[i].corners, corners);
            if (!isInsideFrame(composition, visiblePart)) return true;
        }
        return false;
    }

    /* Tells whether a parent makes a visible layer clearly larger than it is at the chosen time. */
    function isEnlargedLater(composition, results, chosenResult) {
        for (var i = 0; i < results.length; i++) {
            var corners = results[i].corners;
            /* Without corners, the layer may be visible. */
            var isVisible = corners.length === 0 || getVisiblePart(composition, corners, corners).length > 0;
            if (isVisible && results[i].area > chosenResult.area * MAX_ENLARGEMENT) return true;
        }
        return false;
    }


    /* ---------- Compose: best time to change links ---------- */

    /* Examines at which times parents can be removed. The first result is for the preferred time, or for
       the nearest one in the range. The others are only made when that one is not usable, or when the
       best time is needed. May change the current time.
       parents:       the parents to remove. Each can be null
       measuredLayer: the layer whose corners are measured, or null
       isCalculable:  the result of canCalculateCorners for this layer
       Each result describes one time:
       time:     the time itself
       area:     the area factor of the first parent
       isUsable: whether no parent is scaled down to almost nothing. A layer that is separated from
                 such a parent would keep this size for good
       corners:  the corners of the measured layer
       isInside: whether these corners are inside the frame */
    function examineTimes(composition, range, preferredTime, parents, measuredLayer, isCalculable, needsBest) {
        var results = [];

        function examine(time) {
            var result = { time: time, area: getAreaFactor(parents[0], time), isUsable: true, corners: [], isInside: true };

            for (var i = 0; i < parents.length; i++) {
                if (getAreaFactor(parents[i], time) < MIN_AREA_FACTOR) result.isUsable = false;
            }
            if (measuredLayer) {
                result.corners = getCornersAt(composition, measuredLayer, time, isCalculable);
                result.isInside = isInsideFrame(composition, result.corners);
            }
            results.push(result);
        }

        examine(Math.min(Math.max(preferredTime, range.start), range.end));
        if (needsBest || !results[0].isUsable) {
            var times = getSampleTimes(composition, range, MAX_PARENT_SAMPLES);
            for (var i = 0; i < times.length; i++) examine(times[i]);
        }
        return results;
    }

    /* Returns the best result of examineTimes. The new composition draws a layer in the size and at
       the place that it has at this time, and cuts off what is outside the frame. So the layer should
       be as large as possible, but completely inside. If it never is, less is cut off from a small one.
       Of equal results, the first one is returned, and with it the preferred time. */
    function chooseTime(results) {
        var tolerance = 1.02;
        var best = results[0];

        for (var i = 1; i < results.length; i++) {
            var result = results[i];
            var isBetter;

            if (result.isUsable !== best.isUsable) {
                isBetter = result.isUsable;
            } else if (result.isInside !== best.isInside) {
                isBetter = result.isInside;
            } else if (result.isInside) {
                isBetter = result.area > best.area * tolerance;
            } else {
                isBetter = result.area * tolerance < best.area;
            }
            if (isBetter) best = result;
        }
        return best;
    }


    /* ---------- Compose: links of a layer and its track matte ---------- */

    /* Describes how a layer and its track matte are linked. The links between the two are made again inside
       the new composition. Links to other layers can only stay in the original one. Returns:
       parentLayer:      the parent of the layer, or null
       matteLayer:       the track matte of the layer, or null
       matteParent:      the parent of the track matte, or null
       followsMatte:     the parent of the layer is its track matte
       leadsMatte:       the parent of the track matte is the layer
       outerParent:      the parent of the layer, when it is another layer than its track matte
       outerMatteParent: the parent of the track matte, when it is another layer
       keepsParent:      the new layer can take over the parent
       losesParent:      the layer or its track matte can no longer follow a parent
       carriesMatte:     the track matte will follow a parent that it did not have
       needsMotionBlur:  the motion of a kept parent acts on the new layer, so its blur is needed there */
    function describeLinks(layer) {
        var matteLayer = getMatteLayer(layer);
        var links = {
            parentLayer: layer.parent || null,
            matteLayer: matteLayer,
            matteParent: matteLayer ? matteLayer.parent : null,
            followsMatte: isLinkedTo(layer, matteLayer),
            leadsMatte: isLinkedTo(matteLayer, layer)
        };

        links.outerParent = links.followsMatte ? null : links.parentLayer;
        links.outerMatteParent = links.leadsMatte ? null : links.matteParent;
        links.keepsParent = !!links.outerParent && is2D(layer) && is2D(links.outerParent);
        links.losesParent = !links.keepsParent && (!!links.outerParent || !!links.outerMatteParent);
        links.carriesMatte = links.keepsParent && !!matteLayer && !links.leadsMatte && !isSameLayer(links.matteParent, links.parentLayer);
        links.needsMotionBlur = links.keepsParent && layer.motionBlur;
        return links;
    }

    /* Removes the parents of a layer and of its track matte. After Effects would drop them as well,
       but then both would stay where they are at the start of the composition. Here they stay where
       they are at a time that is chosen for this. May change the current time.
       range:         the result of getShownRange for the layer
       preferredTime: the time to choose when there is no better one
       Returns the result of describeLinks, and in addition:
       time:        the time at which the links are removed and must be made again
       isUsable:    false when the parents are always scaled down to almost nothing, so that there is no
                    size to restore
       isCropped:   the new composition cuts off a part that a kept parent moves into the frame
       isEnlarged:  a kept parent enlarges the layer after it is drawn
       layerPlaces, mattePlaces: where the layer and its track matte must be afterwards. Only linked
                    layers can be out of place, so these lists are empty for others
       isLayerCalculable, isMatteCalculable: the results of canCalculateCorners for both */
    function removeLinks(composition, layer, range, preferredTime) {
        var links = describeLinks(layer);
        links.time = preferredTime;
        links.isUsable = true;
        links.isCropped = false;
        links.isEnlarged = false;
        links.layerPlaces = [];
        links.mattePlaces = [];
        if (!links.parentLayer && !links.matteParent) return links;

        links.isLayerCalculable = canCalculateCorners(composition, layer);
        links.isMatteCalculable = !!links.matteLayer && canCalculateCorners(composition, links.matteLayer);

        /* Every time is equally good when no parent moves. Then the current time does not have to be
           changed, unless After Effects must measure something while the layer is shown. */
        var isStill = !isMoving(links.outerParent) && !isMoving(links.outerMatteParent);
        var canUseAnyTime = isStill && links.isLayerCalculable && (!links.matteLayer || links.isMatteCalculable);
        var hasMovingParent = links.keepsParent && isMoving(links.outerParent);
        var results = examineTimes(composition, canUseAnyTime ? getWholeRange(composition) : range, preferredTime,
            [links.parentLayer, links.matteParent], is2D(layer) ? layer : null, links.isLayerCalculable, hasMovingParent);
        var chosenResult = (hasMovingParent || !results[0].isUsable) ? chooseTime(results) : results[0];
        links.time = chosenResult.time;
        links.isUsable = chosenResult.isUsable;
        goToTime(composition, links.time);

        if (range.isShown) {
            /* Where the motion of a parent is lost, only the place at the chosen time can be kept. */
            var hasSharedParent = links.keepsParent && (!links.outerMatteParent || isSameLayer(links.outerMatteParent, links.outerParent));
            storePlaces(composition, layer, links, (isStill || hasSharedParent) ? getSampleTimes(composition, range, MAX_RESULT_SAMPLES) : null);
        }

        if (links.parentLayer) layer.parent = null;
        if (links.matteParent) setAttribute(links.matteLayer, 'parent', null);

        if (range.isShown && hasMovingParent) {
            links.isEnlarged = links.isUsable && isEnlargedLater(composition, results, chosenResult);
            links.isCropped = isCutOff(composition, layer, results);
        }
        return links;
    }

    /* Stores in the links where a layer and its track matte must be afterwards. The current time must be
       the one of the links.
       sampleTimes: other times at which the places must be kept, or null when only the time of the links
                    counts. They need places that can be calculated */
    function storePlaces(composition, layer, links, sampleTimes) {
        if (links.keepsParent || links.followsMatte) {
            links.layerPlaces = getPlaces(composition, layer, (sampleTimes && links.isLayerCalculable) ? sampleTimes : [links.time], links.isLayerCalculable);
        }
        if (links.matteParent) {
            links.mattePlaces = getPlaces(composition, links.matteLayer, (sampleTimes && links.isMatteCalculable) ? sampleTimes : [links.time], links.isMatteCalculable);
        }
    }

    /* Links the layer and its track matte inside the new composition like they were before. Must be called
       while both compositions still have the same timing. */
    function restoreInnerLinks(newComposition, innerLayer, links) {
        if (!links.followsMatte && !links.leadsMatte) return;

        var innerMatte = getMatteLayer(innerLayer);
        if (!innerMatte) throw new Error('The track matte was not found in the new composition.');

        goToTime(newComposition, links.time);
        if (links.followsMatte) innerLayer.parent = innerMatte;
        if (links.leadsMatte) setAttribute(innerMatte, 'parent', innerLayer);
    }

    /* Restores the links in the original composition. The new layer gets the parent of the composed one.
       After Effects can keep the current times of a composition and of the ones inside it the same. So a
       change of the new composition can move the time here, and it has to be set again. */
    function restoreOuterLinks(composition, precompLayer, links) {
        if (links.keepsParent || links.matteParent) goToTime(composition, links.time);

        if (links.keepsParent) precompLayer.parent = links.parentLayer;
        if (links.needsMotionBlur) precompLayer.motionBlur = true;

        /* Since After Effects 23, the original track matte stays, because other layers can use it. They can
           also be linked to it, so it always gets a parent again. */
        if (links.matteParent && isInComposition(links.matteLayer, composition)) {
            setAttribute(links.matteLayer, 'parent', links.leadsMatte ? precompLayer : links.matteParent);
        }
    }


    /* ---------- Compose: results of expressions and effects ---------- */

    /* Tells whether the result of a property can depend on the composition around its layer: when it
       has a working expression, or when it is an effect setting that refers to a layer. */
    function dependsOnComposition(property) {
        if (property.propertyValueType === PropertyValueType.LAYER_INDEX) return property.value > 0;
        return property.expressionEnabled && !property.expressionError;
    }

    /* Returns where the properties are that can depend on the composition. Each place is a list of
       property numbers, because the properties cannot be accessed once their layer has moved.
       path: the place of the group itself, which is an empty list for a layer */
    function findDependentProperties(group, path) {
        var propertyCount = group.numProperties;
        var places = [];

        for (var i = 1; i <= propertyCount; i++) {
            try {
                var property = group.property(i);
                var place = path.concat(i);

                if (property.propertyType !== PropertyType.PROPERTY) {
                    places = places.concat(findDependentProperties(property, place));
                } else if (dependsOnComposition(property)) {
                    places.push(place);
                }
            } catch (error) {
                /* A property that cannot be read, such as one of a third-party effect, cannot be
                   compared either. It is left out, because this must not stop Compose. */
            }
        }
        return places;
    }

    function getPropertyAt(layer, place) {
        var property = layer;
        for (var i = 0; i < place.length; i++) property = property.property(place[i]);
        return property;
    }

    /* Returns the result of a property at a time, in a form that isSameResult can compare. For a
       setting that refers to a layer, it is the name of this layer, or an empty text without one. */
    function readResult(composition, property, time) {
        if (property.propertyValueType === PropertyValueType.LAYER_INDEX) {
            return (property.value > 0) ? composition.layer(property.value).name : '';
        }

        var result = property.valueAtTime(time, false);
        if (property.expressionError) throw new Error(property.expressionError);
        if (property.propertyValueType === PropertyValueType.TEXT_DOCUMENT) return result.text;
        if (property.propertyValueType === PropertyValueType.SHAPE) return result.vertices;
        return result;
    }

    /* Returns the results of the properties at the given places, or null when one of them cannot be
       read, such as that of an expression that no longer works.
       timeOffset: is added to each time. It is not zero when the layer was shifted */
    function readResults(composition, layer, places, times, timeOffset) {
        var results = [];

        try {
            for (var i = 0; i < places.length; i++) {
                var property = getPropertyAt(layer, places[i]);
                for (var j = 0; j < times.length; j++) results.push(readResult(composition, property, times[j] + timeOffset));
            }
        } catch (error) {
            return null;
        }
        return results;
    }

    /* Compares numbers, texts, and lists of them. The tolerance absorbs rounding. A result that cannot
       be read is null, and is never the same as another one. */
    function isSameResult(firstResult, secondResult) {
        var tolerance = 0.02;
        if (firstResult === null || secondResult === null) return false;

        if ((firstResult instanceof Array) && (secondResult instanceof Array)) {
            if (firstResult.length !== secondResult.length) return false;
            for (var i = 0; i < firstResult.length; i++) {
                if (!isSameResult(firstResult[i], secondResult[i])) return false;
            }
            return true;
        }
        if (typeof firstResult === 'number' && typeof secondResult === 'number') {
            return Math.abs(firstResult - secondResult) < tolerance;
        }
        return firstResult === secondResult;
    }


    /* ---------- Compose: new composition ---------- */

    /* Tells whether a layer is longer than a composition can be. Half a frame of tolerance absorbs
       rounding. */
    function isTooLong(composition, layer) {
        var timeSpan = getFrameSpan(composition, layer);
        return timeSpan.end - timeSpan.start > MAX_DURATION + composition.frameDuration / 2;
    }

    /* Returns the switches of a layer that belong to the original composition, and resets them. Left
       on the layer, they would have no effect inside the new composition, or even hide the layer. */
    function takeOuterSwitches(layer) {
        var values = {};

        for (var i = 0; i < OUTER_SWITCHES.length; i++) {
            var outerSwitch = OUTER_SWITCHES[i];
            if (outerSwitch.needsPicture && !hasPicture(layer)) continue;

            values[outerSwitch.name] = layer[outerSwitch.name];
            if (values[outerSwitch.name] !== outerSwitch.neutralValue) layer[outerSwitch.name] = outerSwitch.neutralValue;
        }
        return values;
    }

    /* Sets the switches that takeOuterSwitches returned. Values that are neutral matter too: After
       Effects turns on Solo for a new layer when another layer of the composition is soloed. */
    function applyOuterSwitches(layer, values) {
        for (var i = 0; i < OUTER_SWITCHES.length; i++) {
            var name = OUTER_SWITCHES[i].name;
            if (values[name] !== undefined && layer[name] !== values[name]) layer[name] = values[name];
        }
    }

    /* Returns the layer that shows the new composition. It takes the place of the pre-composed
       layer. The search goes up from there, in case a track matte above it was moved as well. */
    function findPrecompLayer(composition, newComposition, layerIndex) {
        for (var i = Math.min(layerIndex, composition.numLayers); i >= 1; i--) {
            var source = composition.layer(i).source;
            if (source && source.id === newComposition.id) return composition.layer(i);
        }
        throw new Error('The pre-composed layer was not found.');
    }

    /* Returns the composed layer inside its new composition. Other layers can be there too, even with
       the same name, so it is found by its mark. */
    function findInnerLayer(newComposition) {
        for (var i = 1; i <= newComposition.numLayers; i++) {
            if (newComposition.layer(i).comment === COMPOSED_MARK) return newComposition.layer(i);
        }
        throw new Error('The composed layer was not found in the new composition.');
    }

    /* Returns the topmost layer with a name, or null when there is none. */
    function findLayerByName(composition, name) {
        for (var i = 1; i <= composition.numLayers; i++) {
            if (composition.layer(i).name === name) return composition.layer(i);
        }
        return null;
    }

    /* Returns the layers that After Effects copied into a new composition, because the composed one
       needs them: layers that its effects refer to and, since After Effects 23, its track matte. The
       originals stay where they are. Before, a track matte was moved, so it has no original, even when
       another layer has the same name. */
    function findCopies(composition, newComposition, innerLayer) {
        var movedMatte = isMatteTiedToOrder() ? getMatteLayer(innerLayer) : null;
        var copies = [];

        for (var i = 1; i <= newComposition.numLayers; i++) {
            var layer = newComposition.layer(i);
            if (isSameLayer(layer, innerLayer) || isSameLayer(layer, movedMatte)) continue;

            var original = findLayerByName(composition, layer.name);
            if (original) copies.push({ layer: layer, original: original });
        }
        return copies;
    }

    /* Leaves only the composed layer visible and audible in its new composition. Track mattes and
       effects also work with a layer that is hidden and muted. */
    function silenceOtherLayers(newComposition, innerLayer, copies) {
        var i;

        /* A soloed layer would hide the composed one. */
        for (i = 1; i <= newComposition.numLayers; i++) {
            var layer = newComposition.layer(i);
            if (!isSameLayer(layer, innerLayer) && layer.solo) setAttribute(layer, 'solo', false);
        }

        /* The originals can still be seen and heard. */
        for (i = 0; i < copies.length; i++) {
            if (hasPicture(copies[i].layer)) setAttribute(copies[i].layer, 'enabled', false);
            if (copies[i].layer.hasAudio) setAttribute(copies[i].layer, 'audioEnabled', false);
        }
    }

    /* Gives a new composition the frame rate of the original one. After Effects uses the one of the clip
       when it pre-composes a single clip. Then the frames of both compositions are at different times: the
       first or the last one can be empty, links cannot be made again at the exact time, and expressions
       that count frames give another result. */
    function matchFrameRate(newComposition, composition) {
        if (newComposition.frameRate !== composition.frameRate) newComposition.frameRate = composition.frameRate;
    }

    /* Shifts the content of a new composition, so that the composed layer starts at zero and fills the
       whole duration. The layers that it needs must keep their timing, so every layer is shifted.
       composedLayer: the composed layer inside the new composition
       timeSpan:      the result of getFrameSpan for the layer */
    function fitToTimeSpan(newComposition, composedLayer, timeSpan) {
        var frameDuration = newComposition.frameDuration;
        var longestCount = Math.floor(MAX_DURATION / frameDuration + MAX_FRAME_TOLERANCE);
        var frameCount = Math.round((timeSpan.end - timeSpan.start) / frameDuration);

        for (var i = 1; i <= newComposition.numLayers; i++) {
            var innerLayer = newComposition.layer(i);
            setAttribute(innerLayer, 'startTime', innerLayer.startTime - timeSpan.contentStart);
        }

        /* After Effects rounds the times that it is given. Even the smallest gap before the layer would
           make the first frame empty. */
        var gap = getTimeSpan(composedLayer).start;
        if (gap > 0 && gap < MIN_FRAME_TOLERANCE * frameDuration) {
            composedLayer[composedLayer.inPoint < composedLayer.outPoint ? 'inPoint' : 'outPoint'] = 0;
        }

        newComposition.workAreaStart = 0;
        newComposition.duration = Math.min(frameCount, longestCount) * frameDuration;
        newComposition.workAreaDuration = newComposition.duration;
    }

    /* Moves a layer into a new composition that starts and ends with it. The new layer in the original
       composition keeps the place, the time and the outer switches of the old one.
       links: what removeLinks returned for the layer
       Returns:
       layer:       the new layer
       composition: the new composition
       innerLayer:  the old layer inside the new composition
       copies:      the result of findCopies */
    function moveIntoComposition(composition, layer, newName, timeSpan, links) {
        var layerIndex = layer.index;
        var comment = layer.comment;
        var outerSwitches = takeOuterSwitches(layer);

        layer.comment = COMPOSED_MARK;
        var newComposition = composition.layers.precompose([layerIndex], newName, true);
        var innerLayer = findInnerLayer(newComposition);
        innerLayer.comment = comment;

        matchFrameRate(newComposition, composition);
        restoreInnerLinks(newComposition, innerLayer, links);
        fitToTimeSpan(newComposition, innerLayer, timeSpan);
        var copies = findCopies(composition, newComposition, innerLayer);
        silenceOtherLayers(newComposition, innerLayer, copies);

        var newLayer = findPrecompLayer(composition, newComposition, layerIndex);
        newLayer.startTime = timeSpan.start;
        setTimeSpan(newLayer, { start: timeSpan.start, end: Math.min(timeSpan.end, timeSpan.start + newComposition.duration) });
        applyOuterSwitches(newLayer, outerSwitches);
        restoreOuterLinks(composition, newLayer, links);

        return { layer: newLayer, composition: newComposition, innerLayer: innerLayer, copies: copies };
    }

    /* Pre-composes one layer like the native dialog does with "Move all attributes into the new
       composition" and "Adjust composition duration to the time span of the selected layers".
       Scripting has no parameter for the second option, so the times are adjusted here.
       Unlike in the dialog, the parent and the switches in OUTER_SWITCHES stay on the new layer.
       May change the current time.
       preferredTime: the time at which links are changed when there is no better one
       Returns:
       layer:       the new layer
       links:       the links from removeLinks
       isAltered:   whether an expression or an effect of the layer, or of a layer that it needs, gives
                    another result now
       isDisplaced: whether the layer or its track matte is at another place now. The transform values are
                    adjusted when links change, but an expression overrides them, and they cannot
                    describe the distortion of a rotated layer by a parent with unequal scale */
    function precomposeLayer(composition, layer, newName, preferredTime) {
        var timeSpan = getFrameSpan(composition, layer);
        var range = getShownRange(composition, timeSpan);
        var matteLayer = getMatteLayer(layer);

        /* Expressions that use the parent stop working without it, so they are searched for before. */
        var places = findDependentProperties(layer, []);
        var mattePlaces = matteLayer ? findDependentProperties(matteLayer, []) : [];

        /* Between two frames, rounding cannot turn a result into that of the frame before. */
        var times = getSampleTimes(composition, range, MAX_RESULT_SAMPLES);
        var oldOffset = composition.frameDuration / 2;
        var newOffset = oldOffset - timeSpan.start;

        /* The results are read without the parent, because it changes the values that are adjusted for
           it. Only the link between the layer and its track matte is made again inside the new
           composition, so there the results with the parent count. */
        var linkedResults = isLinkedTo(layer, matteLayer) ? readResults(composition, layer, places, times, oldOffset) : null;
        var linkedMatteResults = isLinkedTo(matteLayer, layer) ? readResults(composition, matteLayer, mattePlaces, times, oldOffset) : null;
        var links = removeLinks(composition, layer, range, preferredTime);
        var oldResults = [linkedResults || readResults(composition, layer, places, times, oldOffset)];
        if (matteLayer) oldResults.push(linkedMatteResults || readResults(composition, matteLayer, mattePlaces, times, oldOffset));

        var moved = moveIntoComposition(composition, layer, newName, timeSpan, links);
        var innerMatte = getMatteLayer(moved.innerLayer);
        var newResults = [readResults(moved.composition, moved.innerLayer, places, times, newOffset)];
        if (matteLayer) newResults.push(readResults(moved.composition, innerMatte, mattePlaces, times, newOffset));

        for (var i = 0; i < moved.copies.length; i++) {
            /* The track matte is compared above. A copy loses the parent of its original, which changes
               its transform values, so these two cannot be compared. */
            var original = moved.copies[i].original;
            if (moved.copies[i].layer.isTrackMatte || original.parent) continue;

            var copyPlaces = findDependentProperties(original, []);
            oldResults.push(readResults(composition, original, copyPlaces, times, oldOffset));
            newResults.push(readResults(moved.composition, moved.copies[i].layer, copyPlaces, times, newOffset));
        }

        /* An expression with another result can move the layer as well, but that is a reason of its own. */
        var isAltered = !isSameResult(oldResults, newResults);
        var isDisplaced = !isAltered && (!isInPlace(moved.innerLayer, moved.layer, links.layerPlaces, links.isLayerCalculable) ||
            !isInPlace(innerMatte, moved.layer, links.mattePlaces, links.isMatteCalculable));
        if (range.isShown && !links.isUsable) isDisplaced = true;

        return { layer: moved.layer, links: links, isAltered: isAltered, isDisplaced: isDisplaced };
    }


    /* ---------- Compose: layers linked to a composed one ---------- */

    /* Adds layers to a list of watched ones, with their places at some times. So the ones that are
       displaced can be found later. Layers without a parent cannot be displaced, so they are left out, and
       also the ones whose places cannot be calculated. */
    function watchLayers(composition, layers, times, watchedLayers) {
        for (var i = 0; i < layers.length; i++) {
            if (!layers[i].parent || !canCalculateCorners(composition, layers[i])) continue;
            watchedLayers.push({ layer: layers[i], places: getPlaces(composition, layers[i], times, true) });
        }
    }

    /* Separates layers from their parent and watches them. They stay where they are at the current time,
       unless the parent is scaled to zero then. Returns the time at which they must be linked again. */
    function detachChildren(composition, children, parentLayer, currentTime, watchedLayers) {
        if (children.length === 0) return currentTime;

        var time = chooseTime(examineTimes(composition, getWholeRange(composition), currentTime, [parentLayer], null, false, false)).time;
        watchLayers(composition, children, [time], watchedLayers);
        setParentAt(composition, children, null, time);
        return time;
    }

    /* Prepares the layers that are linked to a layer or to its track matte for the moment when these are
       moved. Must be called before that. May change the current time. Returns:
       matteLayer:     the track matte of the layer, or null
       matteName:      its name
       leadsMatte:     whether the parent of the track matte is the layer
       hasMotion:      whether motion that others can follow is inside the new composition afterwards
       hasMatteMotion: the same for motion of the track matte that others do follow
       children, matteChildren: the layers that were separated and must be linked again
       childTime, matteChildTime: the times for this
       watchedLayers:  the layers that must stay in place */
    function detachLinkedLayers(composition, layer, currentTime) {
        var links = describeLinks(layer);
        var matteLayer = links.matteLayer;
        var linked = {
            matteLayer: matteLayer,
            matteName: matteLayer ? matteLayer.name : '',
            leadsMatte: links.leadsMatte,
            /* When the layer is linked to its track matte, this link is made again inside the new
               composition, so the motion of the matte counts as well. */
            hasMotion: hasOwnMotion(layer) || (links.followsMatte && isMoving(matteLayer)),
            hasMatteMotion: false,
            children: [],
            childTime: currentTime,
            matteChildren: [],
            matteChildTime: currentTime,
            watchedLayers: []
        };
        var losesMotion = linked.hasMotion || (!links.keepsParent && isMoving(layer));
        var allTimes = getSampleTimes(composition, getWholeRange(composition), MAX_RESULT_SAMPLES);

        /* After Effects links the children of a moving layer to the new layer, but leaves them where
           they are at the start of the composition. Here they stay where they are at the current time.
           A track matte that is linked to its layer moves along with it instead. */
        var children = getChildren(composition, layer, matteLayer);
        if (losesMotion) {
            linked.children = children;
            linked.childTime = detachChildren(composition, children, layer, currentTime, linked.watchedLayers);
        } else {
            watchLayers(composition, children, allTimes, linked.watchedLayers);
        }
        if (!matteLayer) return linked;

        /* Before After Effects 23, the track matte is moved as well. Later versions keep the original,
           but it can be at another place when it was linked to a moving layer. */
        var losesMatteMotion = linked.leadsMatte && losesMotion;
        watchLayers(composition, [matteLayer], losesMatteMotion ? [currentTime] : allTimes, linked.watchedLayers);
        if (isMatteTiedToOrder() || losesMatteMotion) {
            linked.matteChildren = getChildren(composition, matteLayer, layer);
            linked.matteChildTime = detachChildren(composition, linked.matteChildren, matteLayer, currentTime, linked.watchedLayers);
            linked.hasMatteMotion = isMatteTiedToOrder() && linked.matteChildren.length > 0 && hasOwnMotion(matteLayer);
        }
        return linked;
    }

    /* Links the layers again that detachLinkedLayers separated. May change the current time.
       matteParent: the parent that the track matte had. When the matte was moved, its children follow
                    this one, so that they lose as little motion as possible */
    function attachLinkedLayers(composition, linked, newLayer, matteParent) {
        var newMatteParent = linked.leadsMatte ? newLayer : matteParent;
        if (linked.matteChildren.length > 0 && isInComposition(linked.matteLayer, composition)) newMatteParent = linked.matteLayer;

        setParentAt(composition, linked.children, newLayer, linked.childTime);
        setParentAt(composition, linked.matteChildren, newMatteParent, linked.matteChildTime);
    }

    /* Tells whether layers that are linked to a new layer no longer follow a motion that is inside its
       composition now. An original track matte can be linked to it too, but often nobody can see it. When
       the matte was moved, its children are linked to the new layer instead. */
    function hasLostFollowers(composition, linked) {
        if (!linked.hasMotion) return false;
        if (linked.children.length > 0) return true;
        if (!linked.leadsMatte) return false;
        return isInComposition(linked.matteLayer, composition) ? !isUnseen(composition, linked.matteLayer) : linked.matteChildren.length > 0;
    }

    /* Returns the names of the layers from watchLayers that are at another place now. A layer that nobody
       can see, or that was moved into another composition, is left out. */
    function getDisplacedNames(composition, watchedLayers) {
        var names = [];

        for (var i = 0; i < watchedLayers.length; i++) {
            var layer = watchedLayers[i].layer;
            if (!isInComposition(layer, composition) || isInPlace(layer, null, watchedLayers[i].places, true)) continue;
            if (!isUnseen(composition, layer)) names.push(layer.name);
        }
        return names;
    }


    /* ---------- Compose ---------- */

    /* Pre-composes one layer and adds its name to the lists of the report that apply to it. May change
       the current time.
       currentTime: the time that the user sees. Linked layers stay where they are at this time
       Returns the new layer. */
    function composeLayer(composition, layer, newName, sharesSpace, currentTime, report) {
        /* The layer cannot be accessed once it has moved, so it is examined before. */
        var layerName = layer.name;
        var facts = {
            showsPicture: !layer.nullLayer,
            isIsolated: (isAdjustment(layer) || isCameraOrLight(layer)) && layer.enabled,
            sharesSpace: sharesSpace
        };

        var linked = detachLinkedLayers(composition, layer, currentTime);
        var result = precomposeLayer(composition, layer, newName, currentTime);
        attachLinkedLayers(composition, linked, result.layer, result.links.matteParent);

        facts.links = result.links;
        facts.isAltered = result.isAltered;
        facts.isDisplaced = result.isDisplaced;
        facts.hasLostFollowers = hasLostFollowers(composition, linked);
        reportLayer(report, COMPOSE_WARNINGS, layerName, facts);

        /* Other layers can be affected as well. */
        if (linked.hasMatteMotion) addToList(report.parentNames, [linked.matteName]);
        addToList(report.displacedNames, getDisplacedNames(composition, linked.watchedLayers));
        return result.layer;
    }

    /* Checks all selected layers before the first one is changed. So nothing happens when one of them is
       too long, and layers that are composed together still count as sharing their 3D space.
       Returns for each layer whether it shares this space. */
    function examineSelection(composition, selection) {
        var spatialLayers = getSpatialLayers(composition);
        var sharesSpace = [];

        for (var i = 0; i < selection.length; i++) {
            if (isTooLong(composition, selection[i])) {
                throw addLayerToError(selection[i].name, 'It is longer than three hours, the limit for a composition.');
            }
            sharesSpace.push(isSharingSpace(composition, selection[i], spatialLayers));
        }
        return sharesSpace;
    }

    /* Pre-composes every selected layer separately, as "<layer name> Comp <number>".
       Returns a report with the names of the layers that may look different afterwards. */
    function composeLayers(composition) {
        var selection = composition.selectedLayers;
        var sharesSpace = examineSelection(composition, selection);
        var existingNames = getCompositionNames();
        var currentTime = composition.time;
        var newLayers = [];
        var remainingLayers = [];
        var report = createReport(COMPOSE_WARNINGS);
        var i;

        try {
            for (i = 0; i < selection.length; i++) {
                /* Before After Effects 23, a track matte is moved together with its layer. */
                if (!isInComposition(selection[i], composition)) continue;

                var layerName = selection[i].name;
                var baseName = layerName + ' Comp';
                var newName = baseName + ' ' + getNextNumber(baseName, existingNames);

                try {
                    newLayers.push(composeLayer(composition, selection[i], newName, sharesSpace[i], currentTime, report));
                } catch (error) {
                    throw addLayerToError(layerName, error);
                }
                existingNames.push(newName);
            }
        } finally {
            /* Moving the current time is slow, so it is only restored once. */
            goToTime(composition, currentTime);
        }

        for (i = 0; i < newLayers.length; i++) {
            if (isInComposition(newLayers[i], composition)) remainingLayers.push(newLayers[i]);
        }
        selectOnly(composition, remainingLayers);
        return report;
    }


    /* ---------- User interface ---------- */

    function handleAdd(layerType, options) {
        var composition = requireComposition();
        if (!composition) return;

        runAsUndoStep('Add ' + layerType.label, function () {
            addLayers(composition, layerType, options);
        });
    }

    /* Runs an action for the selected layers of the active composition, and shows what it reports.
       warnings: the table for the report that the action returns */
    function runOnSelection(stepName, warnings, action) {
        var composition = requireComposition();
        if (!composition) return;

        if (composition.selectedLayers.length === 0) {
            showNotice('Select at least one layer in "' + shortenName(composition.name) + '" first.');
            return;
        }

        var notice = '';
        var hasErrors = false;
        runAsUndoStep(stepName, function () {
            var report = action(composition);
            notice = getNotice(stepName, warnings, report);
            hasErrors = report.errors.length > 0;
        });
        if (notice) showNotice(notice, hasErrors);
    }

    function handleCenter() {
        runOnSelection('Center', CENTER_WARNINGS, centerLayers);
    }

    function handleCompose() {
        runOnSelection('Compose', COMPOSE_WARNINGS, composeLayers);
    }

    /* Adds a radio button for each layer type. Returns a function that tells which type is chosen. */
    function addTypeButtons(container) {
        var typePanel = configure(container.add('panel'), {
            orientation: 'column',
            alignment: ['fill', 'fill'],
            alignChildren: ['left', 'center'],
            spacing: 4,
            margins: 8
        });
        var buttons = [];

        for (var i = 0; i < LAYER_TYPES.length; i++) {
            buttons.push(typePanel.add('radiobutton', undefined, LAYER_TYPES[i].label));
        }
        buttons[0].value = true;

        return function () {
            for (var j = 0; j < buttons.length; j++) {
                if (buttons[j].value) return LAYER_TYPES[j];
            }
            return LAYER_TYPES[0];
        };
    }

    /* Adds a checkbox for each option. Returns a function that tells which options are on. */
    function addOptionCheckboxes(container) {
        var optionPanel = configure(container.add('panel'), {
            orientation: 'column',
            alignment: ['fill', 'top'],
            alignChildren: ['left', 'top'],
            spacing: 4,
            margins: 8
        });
        var checkboxes = [];

        for (var i = 0; i < ADD_OPTIONS.length; i++) {
            checkboxes.push(configure(optionPanel.add('checkbox', undefined, ADD_OPTIONS[i].label), { helpTip: ADD_OPTIONS[i].helpTip }));
        }

        return function () {
            var options = {};
            for (var j = 0; j < ADD_OPTIONS.length; j++) options[ADD_OPTIONS[j].key] = checkboxes[j].value;
            return options;
        };
    }

    /* Adds the button of an action.
       getLayerType, getOptions: tell what is chosen in the panel */
    function addActionButton(container, action, getLayerType, getOptions) {
        var button = configure(container.add('button', undefined, action.label), {
            alignment: ['fill', 'top'],
            preferredSize: [-1, BUTTON_HEIGHT],
            helpTip: action.helpTip
        });

        button.onClick = function () {
            try {
                action.run(getLayerType(), getOptions());
            } catch (error) {
                /* Nothing was changed yet, because runAsUndoStep reports its own errors. */
                showNotice(action.label + ' could not be started. Nothing has changed.\n\n' + getErrorDetails(error) + '\n\n' + getVersionText(), true);
            }
        };
    }

    /* Builds the interface in the docked panel, or in a floating palette. The content keeps its size and
       stays in the middle when the panel is wider:

           layer types | options
                       | actions
           wide actions              */
    function buildPanel() {
        var isDocked = hostObject instanceof Panel;
        var panel = configure(isDocked ? hostObject : new Window('palette', PRODUCT_NAME, undefined, { resizeable: false }), {
            orientation: 'column',
            alignChildren: ['center', 'top'],
            spacing: 5,
            margins: 5
        });
        var content = configure(panel.add('group'), {
            orientation: 'column',
            alignment: ['center', 'top'],
            alignChildren: ['fill', 'top'],
            spacing: 6
        });
        var columns = configure(content.add('group'), {
            orientation: 'row',
            alignChildren: ['fill', 'fill'],
            spacing: 5
        });

        var getLayerType = addTypeButtons(columns);
        var sideColumn = configure(columns.add('group'), {
            orientation: 'column',
            alignChildren: ['fill', 'top'],
            spacing: 2
        });
        var getOptions = addOptionCheckboxes(sideColumn);
        var sideActions = configure(sideColumn.add('group'), {
            orientation: 'column',
            alignChildren: ['fill', 'top'],
            spacing: 4,
            margins: 4
        });

        for (var i = 0; i < ACTIONS.length; i++) {
            addActionButton(ACTIONS[i].isWide ? content : sideActions, ACTIONS[i], getLayerType, getOptions);
        }

        panel.onResizing = panel.onResize = function () {
            this.layout.resize();
        };

        if (isDocked) {
            panel.layout.layout(true);
            panel.layout.resize();
        } else {
            panel.center();
            panel.show();
        }
    }

    buildPanel();

})(this);
