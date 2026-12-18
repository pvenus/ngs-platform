using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace Vinus.Binari.Runtime
{
    /// <summary>Reusable authored craft workbench. The completion callback owns the returned readable kite texture.</summary>
    public sealed class KiteCraftRuntime : MonoBehaviour
    {
        private enum Step { Cut, Paint, Glue, Tie }
        private const string CutIdle = "재료를 눌러 필요한 모양과 구멍을 따라 자르세요.";
        private static readonly Color32 CutGuide = new Color32(156, 103, 69, 255);
        private static readonly Color32 CutDone = new Color32(91, 65, 44, 255);
        private static readonly Color32 CutFiber = new Color32(239, 211, 162, 255);
        private static readonly Color32 CutLive = new Color32(249, 205, 111, 255);

        private sealed class CutTrack
        {
            public readonly List<Vector2> Points = new List<Vector2>();
            public bool[] Marks;
            public int Count;
            public int SegmentCount => Points.Count - 1;
            public bool Complete => Count == SegmentCount;

            public void Mark(int index)
            {
                index = (index + SegmentCount) % SegmentCount;
                if (Marks[index]) return;
                Marks[index] = true;
                Count++;
            }

        }
        private const int BoardW = KiteCraftSettings.BoardWidth, BoardH = KiteCraftSettings.BoardHeight;
        private KiteCraftSettings settings;
        private Rect PaperRect => settings.surface.paper.Rect;
        private Rect StockRect => settings.surface.stock.Rect;
        private int PaintW => settings.surface.outputWidth;
        private int PaintH => settings.surface.outputHeight;
        private Color32 Cream;
        private Color32[] Pigments;
        private KiteCraftPiece[] pieces;
        private KiteCraftSlot[] slots;
        private KiteCraftConnection[] wires;
        private int[][] slotDeps, wireDeps;
        private bool[] usedRibs, glued, tiedThreads;
        private int stageIndex;
        private bool hostControlled, waiting;
        private Action<string> stageDone;
        private int draggedRib = -1;
        private Vector2 ribPointer;
        private float ribAngle;
        private Vector2 RackCenter(int rib) => pieces[rib].rack;
        private float RackLength(int rib) => pieces[rib].length;

        private int DropTarget(Vector2 point, int rib) => PaperRect.Contains(point)
            ? FindSlot(point, rib, settings.assembly.snapRadius, true) : -1;

        private float RibTargetAngle(Vector2 point, int rib)
        {
            float rest = settings.assembly.restAngleDegrees;
            int slot = DropTarget(point, rib);
            if (slot < 0) return rest;
            Vector2 direction = slots[slot].to - slots[slot].from;
            // Either end may be pressed down; turn through the shortest equivalent arc.
            float theta = Mathf.Atan2(direction.y, direction.x) * Mathf.Rad2Deg;
            return rest + Mathf.Repeat(theta - rest + 90f, 180f) - 90f;
        }

        private void UpdateRibPreview(Vector2 point, float dt)
        {
            if (draggedRib < 0) return;
            float angle = RibTargetAngle(point, draggedRib);
            float next = Mathf.MoveTowardsAngle(ribAngle, angle, settings.assembly.rotationDegreesPerSecond * dt);
            if (!Mathf.Approximately(next, ribAngle) || ribPointer != point) dirty = true;
            ribAngle = next;
            ribPointer = point;
        }

        private int FindSlot(Vector2 p, int rib, float maxDistance, bool onlyEmpty)
        {
            float nearest = maxDistance * maxDistance;
            int picked = -1;
            for (int i = 0; i < glued.Length; i++)
            {
                if ((onlyEmpty && glued[i]) || pieces[rib].group != slots[i].group || !Ready(slotDeps[i], glued)) continue;
                Vector2 a = slots[i].from, delta = slots[i].to - a;
                float t = Mathf.Clamp(Vector2.Dot(p - a, delta) / delta.sqrMagnitude, .08f, .92f);
                float d = (p - (a + t * delta)).sqrMagnitude;
                if (d >= nearest) continue;
                picked = i;
                nearest = d;
            }
            return picked;
        }

        private static bool Ready(int[] required, bool[] complete)
        {
            foreach (int index in required)
                if (!complete[index]) return false;
            return true;
        }

        private static int[][] Dependencies<T>(T[] rows, Func<T, string> id, Func<T, string[]> required)
        {
            var index = new Dictionary<string, int>(StringComparer.Ordinal);
            for (int n = 0; n < rows.Length; n++) index.Add(id(rows[n]), n);
            return rows.Select(r => (required(r) ?? Array.Empty<string>()).Select(k => index[k]).ToArray()).ToArray();
        }
        private static readonly Color32 Ink = new Color32(229, 153, 74, 255);
        private static readonly Color32 Wood = new Color32(151, 102, 55, 255);
        private static readonly Color32 LightWood = new Color32(210, 167, 110, 255);
        private static readonly Color32 CordShadow = new Color32(110, 92, 64, 255);
        private static readonly Color32 CottonCord = new Color32(217, 203, 166, 255);
        private readonly Stack<Color32[]> undo = new Stack<Color32[]>();
        private CutTrack outerCut;
        private CutTrack[] innerCuts;
        private Vector2 snappedCut;
        private bool cutTipVisible, priorInside;
        private CutTrack lastCutTrack;
        private int lastCutSegment = -1;
        private float cutFinishedAt = -1f;
        private Color32[] boardPixels, paintPixels, cleanPaper;
        private Texture2D boardTexture;
        private Canvas canvas;
        private Font temporaryFont;
        private RawImage board;
        private Text title, instruction, footerNote;
        private RectTransform swatches;
        private Button accept, undoButton, clearButton;
        private RectTransform[] paletteMarkers;
        private Action<Texture2D> complete;
        private Action cancel;
        private Step step;
        private int pigment, heldThread = -1;
        private Vector2 threadPointer, threadPressStart;
        private bool painting, tracing, tying, threadPressed;
        private float threadFinishedAt = -1f;
        private bool[] aperture, paperMask;
        private Vector2 pointer, priorPointer;
        private CursorLockMode priorLock;
        private bool priorVisible;
        private bool dirty;

        public bool IsOpen => canvas != null;
        public string CurrentStage => IsOpen ? settings.stages[stageIndex] : null;
        public bool WaitingForStage => IsOpen && waiting;
        public Func<bool> CanCancel { get; set; }
        public void SetPresentationVisible(bool visible)
        {
            if (canvas != null) canvas.gameObject.SetActive(visible);
        }

        /// <summary>When hostControlled, nonfinal stages wait for the authored scene transition to acknowledge the expected next stage.</summary>
        public void Begin(KiteCraftSettings configuration, Action<Texture2D> completed, Action cancelled,
            Action<string> stageCompleted = null, bool hostControlled = false)
        {
            if (IsOpen) throw new InvalidOperationException("A craft workbench session is already open.");
            if (configuration == null) throw new ArgumentNullException(nameof(configuration));
            configuration.Validate();
            complete = completed ?? throw new ArgumentNullException(nameof(completed));
            cancel = cancelled;
            stageDone = stageCompleted;
            this.hostControlled = hostControlled;
            settings = configuration;
            stageIndex = 0;
            waiting = false;
            KiteCraftSettings.TryColor(settings.surface.paperColor, out var paperColor);
            Cream = paperColor;
            Pigments = (settings.stages.Contains(KiteCraftSettings.Paint) ? settings.paint.palette : Array.Empty<string>()).Select(v =>
            {
                KiteCraftSettings.TryColor(v, out var c);
                return (Color32)c;
            }).ToArray();
            pieces = settings.stages.Contains(KiteCraftSettings.Assemble) ? settings.assembly.pieces : Array.Empty<KiteCraftPiece>();
            slots = settings.stages.Contains(KiteCraftSettings.Assemble) ? settings.assembly.slots : Array.Empty<KiteCraftSlot>();
            wires = settings.stages.Contains(KiteCraftSettings.Connect) ? settings.connection.edges : Array.Empty<KiteCraftConnection>();
            slotDeps = Dependencies(slots, s => s.id, s => s.requires);
            wireDeps = Dependencies(wires, w => w.id, w => w.requires);
            usedRibs = new bool[pieces.Length];
            glued = new bool[slots.Length];
            tiedThreads = new bool[wires.Length];
            priorLock = Cursor.lockState;
            priorVisible = Cursor.visible;
            Cursor.lockState = CursorLockMode.None;
            Cursor.visible = true;
            draggedRib = heldThread = -1;
            undo.Clear();
            pigment = 0;
            threadFinishedAt = cutFinishedAt = -1f;
            painting = tracing = tying = false;
            priorInside = cutTipVisible = false;
            ResetBlade();
            MakeCutTracks();
            boardPixels = new Color32[BoardW * BoardH];
            InitializePaper();
            try
            {
                BuildCanvas();
                SetStep(StepAt(stageIndex));
                Repaint();
            }
            catch
            {
                if (IsOpen) Close();
                else { Cursor.lockState = priorLock; Cursor.visible = priorVisible; }
                throw;
            }
        }

        public bool ContinueStage(string nextKind)
        {
            if (!WaitingForStage || stageIndex + 1 >= settings.stages.Length || settings.stages[stageIndex + 1] != nextKind)
                return false;
            waiting = false;
            SetStep(StepAt(++stageIndex));
            return true;
        }

        private Step StepAt(int index)
        {
            switch (settings.stages[index])
            {
                case KiteCraftSettings.Cut: return Step.Cut;
                case KiteCraftSettings.Paint: return Step.Paint;
                case KiteCraftSettings.Assemble: return Step.Glue;
                case KiteCraftSettings.Connect: return Step.Tie;
                default: throw new InvalidOperationException("Unknown craft stage.");
            }
        }

        private void StageCompleted()
        {
            if (waiting || !IsOpen) return;
            string kind = CurrentStage;
            var signal = stageDone;
            if (stageIndex + 1 == settings.stages.Length)
            {
                // Publish output before the scene emits the handoff signal.
                Finish();
                signal?.Invoke(kind);
                return;
            }
            waiting = true;
            tracing = painting = tying = threadPressed = cutTipVisible = false;
            instruction.text = "다음 단계 준비 중";
            accept.interactable = undoButton.interactable = clearButton.interactable = false;
            signal?.Invoke(kind);
            if (!hostControlled && WaitingForStage)
                ContinueStage(settings.stages[stageIndex + 1]);
        }

        private static bool InPolygon(Vector2 p, Vector2[] poly)
        {
            bool result = false;
            for (int i = 0, j = poly.Length - 1; i < poly.Length; j = i++)
            {
                Vector2 a = poly[i], b = poly[j];
                if ((a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x)
                    result = !result;
            }
            return result;
        }

        private static bool InsideHole(Vector2 p, KiteCraftHole hole) => hole.points != null && hole.points.Length > 0
            ? InPolygon(p, hole.points) : (p - hole.center).sqrMagnitude < hole.radius * hole.radius;

        private static byte Grain(byte value, int noise) => (byte)Mathf.Clamp(value + noise, 0, 255);

        private void InitializePaper()
        {
            cleanPaper = new Color32[PaintW * PaintH];
            aperture = new bool[cleanPaper.Length];
            paperMask = new bool[cleanPaper.Length];
            var holes = settings.surface.holes ?? Array.Empty<KiteCraftHole>();
            for (int y = 0; y < PaintH; y++)
            for (int x = 0; x < PaintW; x++)
            {
                Vector2 p = new Vector2(PaperRect.x + (x + .5f) * PaperRect.width / PaintW,
                    PaperRect.y + (y + .5f) * PaperRect.height / PaintH);
                bool rim = InPolygon(p, settings.surface.outline);
                int i = y * PaintW + x;
                paperMask[i] = rim;
                foreach (var hole in holes)
                    if (InsideHole(p, hole)) { aperture[i] = true; break; }
                int grain = ((x * 97 ^ y * 47 ^ (x * y)) & 7) - 3;
                cleanPaper[i] = rim
                    ? new Color32(Grain(Cream.r, grain), Grain(Cream.g, grain), Grain(Cream.b, grain), 255)
                    : new Color32(0, 0, 0, 0);
            }
            paintPixels = (Color32[])cleanPaper.Clone();
        }

        private void BuildCanvas()
        {
            var obj = new GameObject("Kite craft · Canvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            obj.transform.SetParent(transform, false);
            canvas = obj.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.sortingOrder = 220;
            var scaler = obj.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1024, 680);
            scaler.matchWidthOrHeight = 1;
            if (EventSystem.current == null)
            {
                var e = new GameObject("Kite craft · EventSystem", typeof(EventSystem), typeof(StandaloneInputModule));
                e.transform.SetParent(obj.transform, false);
            }

            Font font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
#if UNITY_EDITOR_OSX || UNITY_STANDALONE_OSX
            temporaryFont = Font.CreateDynamicFontFromOSFont(new[] { "Apple SD Gothic Neo", "AppleGothic", "Arial Unicode MS" }, 24);
#elif UNITY_EDITOR_WIN || UNITY_STANDALONE_WIN
            temporaryFont = Font.CreateDynamicFontFromOSFont(new[] { "Malgun Gothic", "Arial" }, 24);
#endif
            if (temporaryFont != null) font = temporaryFont;

            var veil = AddImage(canvas.transform, "Scrim", new Color32(13, 18, 20, 224), Vector2.zero, Vector2.zero);
            RaycastFill(veil.rectTransform);
            var panel = AddImage(veil.transform, "Craft board", new Color32(39, 48, 44, 255), new Vector2(622, 594), Vector2.zero);
            title = AddText(panel.transform, font, "", 27, new Vector2(570, 36), new Vector2(0, 267));
            instruction = AddText(panel.transform, font, "", 17, new Vector2(590, 42), new Vector2(0, 225));
            footerNote = AddText(panel.transform, font, "", 15, new Vector2(586, 32), new Vector2(0, -272));
            var boardObj = new GameObject("Paper work surface", typeof(RectTransform), typeof(RawImage));
            boardObj.transform.SetParent(panel.transform, false);
            board = boardObj.GetComponent<RawImage>();
            Center(board.rectTransform, new Vector2(BoardW, BoardH), new Vector2(0, -3));
            board.raycastTarget = false;
            boardTexture = new Texture2D(BoardW, BoardH, TextureFormat.RGBA32, false);
            boardTexture.name = "Kite craft work surface";
            boardTexture.filterMode = FilterMode.Bilinear;
            board.texture = boardTexture;
            swatches = new GameObject("Pigment palette", typeof(RectTransform)).GetComponent<RectTransform>();
            swatches.SetParent(panel.transform, false);
            Center(swatches, new Vector2(350, 36), new Vector2(-67, -229));
            paletteMarkers = new RectTransform[Pigments.Length];
            for (int i = 0; i < Pigments.Length; i++)
            {
                int captured = i;
                var marker = AddImage(swatches, "Pigment " + (i + 1), Color.white,
                    new Vector2(37, 34), new Vector2((i - (Pigments.Length - 1) * .5f) * 48, 0));
                marker.raycastTarget = false;
                var chip = AddImage(marker.transform, "Color", Pigments[i], new Vector2(31, 28), Vector2.zero);
                var b = chip.gameObject.AddComponent<Button>();
                b.targetGraphic = chip;
                b.onClick.AddListener(() => SelectPigment(captured));
                paletteMarkers[i] = marker.rectTransform;
            }
            undoButton = AddButton(panel.transform, font, "되돌리기", new Vector2(-245, -228), new Vector2(92, 33), UndoPaint);
            clearButton = AddButton(panel.transform, font, "지우기", new Vector2(119, -228), new Vector2(64, 33), ClearPaint);
            accept = AddButton(panel.transform, font, "채색 끝", new Vector2(224, -228), new Vector2(128, 35), AcceptPaint);
            if (Pigments.Length > 0) SelectPigment(0);
        }

        private static void RaycastFill(RectTransform r)
        {
            r.anchorMin = Vector2.zero; r.anchorMax = Vector2.one;
            r.offsetMin = Vector2.zero; r.offsetMax = Vector2.zero;
        }

        private static void Center(RectTransform r, Vector2 size, Vector2 point)
        {
            r.anchorMin = r.anchorMax = r.pivot = new Vector2(.5f, .5f);
            r.sizeDelta = size; r.anchoredPosition = point;
        }

        private static Image AddImage(Transform parent, string name, Color color, Vector2 size, Vector2 pos)
        {
            var o = new GameObject(name, typeof(RectTransform), typeof(Image));
            o.transform.SetParent(parent, false);
            var image = o.GetComponent<Image>();
            image.color = color;
            Center(image.rectTransform, size, pos);
            return image;
        }

        private static Text AddText(Transform parent, Font font, string content, int size, Vector2 dim, Vector2 pos)
        {
            var o = new GameObject("Label", typeof(RectTransform), typeof(Text));
            o.transform.SetParent(parent, false);
            var label = o.GetComponent<Text>();
            Center(label.rectTransform, dim, pos);
            label.font = font;
            label.text = content;
            label.fontSize = size;
            label.color = new Color32(248, 230, 193, 255);
            label.alignment = TextAnchor.MiddleCenter;
            label.raycastTarget = false;
            label.horizontalOverflow = HorizontalWrapMode.Wrap;
            label.verticalOverflow = VerticalWrapMode.Overflow;
            return label;
        }

        private static Button AddButton(Transform p, Font f, string name, Vector2 pos, Vector2 dim, Action callback)
        {
            var image = AddImage(p, name, new Color32(94, 81, 55, 255), dim, pos);
            var b = image.gameObject.AddComponent<Button>();
            b.targetGraphic = image;
            AddText(image.transform, f, name, 14, dim, Vector2.zero);
            b.onClick.AddListener(() => callback());
            return b;
        }

        private static CutTrack Track(Vector2[] points)
        {
            var track = new CutTrack();
            for (int i = 0; i < points.Length; i++)
            {
                Vector2 a = points[i], b = points[(i + 1) % points.Length];
                int n = Mathf.Max(1, Mathf.CeilToInt(Vector2.Distance(a, b) / 8f));
                for (int j = 0; j < n; j++) track.Points.Add(Vector2.Lerp(a, b, j / (float)n));
            }
            track.Points.Add(points[0]);
            track.Marks = new bool[track.SegmentCount];
            return track;
        }

        private static CutTrack HoleTrack(KiteCraftHole hole)
        {
            if (hole.points != null && hole.points.Length > 0) return Track(hole.points);
            int n = Mathf.Max(16, Mathf.RoundToInt(hole.radius * 40f / 42f));
            var points = new Vector2[n];
            for (int j = 0; j < points.Length; j++)
            {
                float t = Mathf.PI * .5f - j * 2f * Mathf.PI / points.Length;
                points[j] = hole.center + hole.radius * new Vector2(Mathf.Cos(t), Mathf.Sin(t));
            }
            return Track(points);
        }

        private void MakeCutTracks()
        {
            outerCut = Track(settings.surface.outline);
            innerCuts = (settings.surface.holes ?? Array.Empty<KiteCraftHole>()).Select(HoleTrack).ToArray();
            if (!settings.stages.Contains(KiteCraftSettings.Cut))
            {
                for (int i = 0; i < outerCut.SegmentCount; i++) outerCut.Mark(i);
                foreach (var track in innerCuts)
                    for (int i = 0; i < track.SegmentCount; i++) track.Mark(i);
            }
        }

        private bool HolesComplete => Array.TrueForAll(innerCuts, t => t.Complete);

        private void SetStep(Step next)
        {
            step = next;
            draggedRib = heldThread = -1;
            tracing = painting = tying = threadPressed = cutTipVisible = false;
            string[] names = { "자르기", "채색", "부품 붙이기", "실 연결" };
            string[] guides = {
                CutIdle,
                "색을 골라 표면 위에 그리세요. 준비되면 채색 끝을 누르세요.",
                "부품을 끌어 표면에 붙이세요.",
                "실을 연결하세요."
            };
            title.text = $"{stageIndex + 1} / {settings.stages.Length}   {names[(int)step]}";
            instruction.text = guides[(int)step];
            bool isPaint = step == Step.Paint;
            swatches.gameObject.SetActive(isPaint);
            accept.gameObject.SetActive(isPaint);
            undoButton.gameObject.SetActive(isPaint);
            clearButton.gameObject.SetActive(isPaint);
            accept.interactable = undoButton.interactable = clearButton.interactable = true;
            if (step == Step.Cut) RefreshCutLabel();
            else if (step == Step.Glue) RefreshRibLabel();
            else if (step == Step.Tie) RefreshThreadLabel();
            else footerNote.text = isPaint ? $"1–{Pigments.Length} 색 선택    Enter 완료    Z 되돌리기    Esc 작업 닫기" : "Esc 작업 닫기";
            dirty = true;
        }

        private void RefreshCutLabel()
        {
            string CutLabel(int count, int total) => count == total ? "완료" : $"{Mathf.FloorToInt(count * 100f / total)}%";
            string holes = innerCuts.Length == 0 ? "" : $"  ·  구멍 {CutLabel(innerCuts.Sum(t => t.Count), innerCuts.Sum(t => t.SegmentCount))}";
            footerNote.text = $"바깥선 {CutLabel(outerCut.Count, outerCut.SegmentCount)}{holes}    Esc 작업 닫기";
        }

        private void RefreshRibLabel()
        {
            var ready = slots.Where((item, i) => !glued[i] && Ready(slotDeps[i], glued)).Select(item => item.label)
                .Where(label => !string.IsNullOrWhiteSpace(label)).Distinct().ToArray();
            instruction.text = ready.Length == 0 ? "부품을 끌어 표면에 붙이세요." : string.Join(" · ", ready) + " 부품을 붙이세요.";
            footerNote.text = $"붙인 부품 {glued.Count(v => v)} / {glued.Length}    Esc 작업 닫기";
        }

        private void RefreshThreadLabel()
        {
            instruction.text = "실을 걸 수 있는 곳을 찾아 연결하세요.";
            footerNote.text = $"실 연결 {tiedThreads.Count(v => v)} / {tiedThreads.Length}    Esc 닫기";
        }

        private void SelectPigment(int index)
        {
            pigment = index;
            for (int i = 0; i < paletteMarkers.Length; i++)
                if (paletteMarkers[i] != null)
                    paletteMarkers[i].GetComponent<Image>().color = i == pigment ?
                        new Color32(255, 231, 181, 255) : new Color32(70, 63, 50, 255);
        }

        private void Update()
        {
            if (!IsOpen || !canvas.gameObject.activeInHierarchy) return;
            if ((CanCancel?.Invoke() ?? true) && Input.GetKeyDown(KeyCode.Escape)) { Cancel(); return; }
            if (waiting) { if (dirty) Repaint(); return; }
            if (step == Step.Tie && threadFinishedAt >= 0f)
            {
                AdvanceThreadCompletion(Time.unscaledTime);
                if (IsOpen && dirty) Repaint();
                return;
            }
            if (step == Step.Cut && AdvanceCutCompletion(Time.unscaledTime))
            {
                if (IsOpen && dirty) Repaint();
                return;
            }
            var r = board.rectTransform;
            bool hasPoint = RectTransformUtility.ScreenPointToLocalPointInRectangle(r, Input.mousePosition, null, out var local);
            pointer = local - r.rect.min;
            bool inside = hasPoint && r.rect.Contains(local);
            bool down = Input.GetMouseButtonDown(0), held = Input.GetMouseButton(0), up = Input.GetMouseButtonUp(0);
            if (step == Step.Paint)
            {
                for (int i = 0; i < Pigments.Length; i++)
                    if (Input.GetKeyDown((KeyCode)((int)KeyCode.Alpha1 + i))) SelectPigment(i);
                if (Input.GetKeyDown(KeyCode.Return) || Input.GetKeyDown(KeyCode.KeypadEnter)) AcceptPaint();
                else if (Input.GetKeyDown(KeyCode.Z)) UndoPaint();
                else if (Input.GetKeyDown(KeyCode.C)) ClearPaint();
            }

            if (!IsOpen || waiting) return;
            if (inside && down) PointerDown(pointer);
            if (inside && held && !down && priorInside) PointerHeld(priorPointer, pointer);
            if (!inside && painting) painting = false;
            if (!inside && cutTipVisible)
            {
                cutTipVisible = false;
                ResetBlade();
                if (step == Step.Cut && cutFinishedAt < 0f) instruction.text = CutIdle;
                dirty = true;
            }
            priorInside = inside;
            if (draggedRib >= 0 && held) UpdateRibPreview(pointer,Time.unscaledDeltaTime);
            if (tying && threadPointer != pointer) { threadPointer = pointer; dirty = true; }
            if (up) PointerUp(pointer, inside);
            priorPointer = pointer;
            if (IsOpen && dirty) Repaint();
        }

        private void PointerDown(Vector2 p)
        {
            switch (step)
            {
                case Step.Cut:
                    if (cutFinishedAt < 0f) { tracing = true; ResetBlade(); }
                    break;
                case Step.Paint:
                    if (PaperRect.Contains(p))
                    {
                        SaveUndo();
                        painting = true;
                        PaintAt(p);
                    }
                    break;
                case Step.Glue:
                    for (int i = 0; i < usedRibs.Length; i++)
                    {
                        Vector2 center = RackCenter(i);
                        if (!usedRibs[i] && Mathf.Abs(p.x - center.x) <= settings.assembly.rackHitRadius &&
                            Mathf.Abs(p.y - center.y) <= RackLength(i)/2 + 10f)
                        {
                            draggedRib = i;
                            ribPointer = p;
                            ribAngle = settings.assembly.restAngleDegrees;
                            instruction.text = pieces[i].label;
                            dirty = true;
                            break;
                        }
                    }
                    break;
                case Step.Tie:
                    if (tying)
                    {
                        // Click-to-click mode: the next press places the thread or lets go.
                        tying = threadPressed = false;
                        TryTieAt(p);
                        dirty = true;
                    }
                    else
                    {
                        int source = FindThreadSource(p);
                        if (source < 0) break;
                        heldThread = source;
                        tying = threadPressed = true;
                        threadPointer = threadPressStart = p;
                        dirty = true;
                    }
                    break;
            }
        }

        private void PointerHeld(Vector2 from, Vector2 to)
        {
            if (draggedRib >= 0) { ribPointer = to; dirty = true; }
            if (tying) { threadPointer = to; dirty = true; }
            if (!tracing && !painting) return;
            Step initial = step;
            // Interpolate pointer motion so coarse input sampling doesn't leave gaps in the cut/paint.
            int steps = Mathf.Clamp(Mathf.CeilToInt(Vector2.Distance(from, to) / (tracing ? 1.25f : 4f)), 1, 100);
            for (int j = 1; j <= steps && initial == step; j++)
            {
                Vector2 p = Vector2.Lerp(from, to, j / (float)steps);
                if (tracing && (from - to).sqrMagnitude > .4f) ShowCutTip(p, true);
                else if (painting) PaintAt(p);
            }
        }

        private void PointerUp(Vector2 p, bool inside)
        {
            if (draggedRib >= 0)
            {
                int rib = draggedRib;
                draggedRib = -1;
                int target = inside ? DropTarget(p,rib) : -1;
                if (target >= 0)
                {
                    glued[target] = true;
                    usedRibs[rib] = true;
                    RefreshRibLabel();
                    if (Array.TrueForAll(glued, v => v)) StageCompleted();
                }
                if (IsOpen && !waiting && step == Step.Glue) RefreshRibLabel();
                dirty = true;
                return;
            }
            if (tying && threadPressed)
            {
                threadPressed = false;
                bool dragged = Vector2.SqrMagnitude(p-threadPressStart) > 36f;
                if (dragged || (inside && AtThreadTarget(p)))
                {
                    tying = false;
                    if (inside && TryTieAt(p)) return;
                }
                // A click on the reel latches the thread until the next click, even after release.
                dirty = true;
            }
            tracing = painting = cutTipVisible = false;
            ResetBlade();
            if (step == Step.Cut && cutFinishedAt < 0f) instruction.text = CutIdle;
            dirty = true;
        }

        private int FindThreadSource(Vector2 p)
        {
            int chosen = -1;
            float best = float.PositiveInfinity;
            for (int i = 0; i < wires.Length; i++)
            {
                if (tiedThreads[i] || !Ready(wireDeps[i], tiedThreads)) continue;
                float d = (p - wires[i].from).sqrMagnitude;
                if (d >= best || d > wires[i].pickupRadius * wires[i].pickupRadius) continue;
                chosen = i;
                best = d;
            }
            return chosen;
        }

        private bool AtThreadTarget(Vector2 p)
        {
            if (heldThread < 0) return false;
            var edge = wires[heldThread];
            return !edge.useDropRect
                ? (p - edge.to).sqrMagnitude <= edge.dropRadius * edge.dropRadius
                : edge.dropRect.Rect.Contains(p);
        }

        private bool TryTieAt(Vector2 p)
        {
            int source = heldThread;
            bool placed = AtThreadTarget(p);
            heldThread = -1;
            if (source < 0 || tiedThreads[source] || !placed) return false;
            tiedThreads[source] = true;
            RefreshThreadLabel();
            if (Array.TrueForAll(tiedThreads, v => v))
            {
                instruction.text = "실을 연결했어요.";
                threadFinishedAt = Time.unscaledTime + settings.connection.finishDelaySeconds;
                dirty = true;
            }
            return true;
        }

        private bool AdvanceCutCompletion(float now)
        {
            if (cutFinishedAt < 0f || now < cutFinishedAt) return false;
            cutFinishedAt = -1f;
            StageCompleted();
            return true;
        }

        private void AdvanceThreadCompletion(float now)
        {
            if (threadFinishedAt < 0f || now < threadFinishedAt) return;
            threadFinishedAt = -1f;
            StageCompleted();
        }

        private void ResetBlade() { lastCutTrack = null; lastCutSegment = -1; }

        private void ShowCutTip(Vector2 p, bool moved)
        {
            CutTrack best = null;
            int segment = -1;
            float bestD = settings.cut.assistRadius * settings.cut.assistRadius;
            Vector2 projected = Vector2.zero;
            void Find(CutTrack track)
            {
                if (track.Complete) return;
                for (int i = 0; i < track.SegmentCount; i++)
                {
                    Vector2 a = track.Points[i], offset = track.Points[i+1] - a;
                    float t = Mathf.Clamp01(Vector2.Dot(p-a,offset) / Mathf.Max(.001f,offset.sqrMagnitude));
                    Vector2 q = a + t*offset;
                    float d = (p-q).sqrMagnitude;
                    if (d >= bestD) continue;
                    bestD=d; best=track; segment=i; projected=q;
                }
            }
            Find(outerCut); foreach (var track in innerCuts) Find(track);
            cutTipVisible = best != null;
            snappedCut = projected;
            dirty = true;
            if (!cutTipVisible || !moved)
            {
                if (!cutTipVisible) { ResetBlade(); if (instruction.text != CutIdle) instruction.text = CutIdle; }
                return;
            }
            const string cuttingLabel = "자르는 중";
            if (instruction.text != cuttingLabel) instruction.text = cuttingLabel;
            int before = best.Count;
            // Only register the blade travel between consecutive samples on the same path.
            // No surrounding marks and no automatic completion of missing stretches.
            if (lastCutTrack == best)
            {
                int delta = segment - lastCutSegment;
                if (delta > best.SegmentCount/2) delta -= best.SegmentCount;
                if (delta < -best.SegmentCount/2) delta += best.SegmentCount;
                if (Mathf.Abs(delta) <= 2)
                    for (int n = 1; n < Mathf.Abs(delta); n++)
                        best.Mark(lastCutSegment + n * Math.Sign(delta));
            }
            best.Mark(segment);
            lastCutTrack = best;
            lastCutSegment = segment;
            if (before != best.Count) RefreshCutLabel();
            if (!outerCut.Complete || !HolesComplete) return;
            tracing = cutTipVisible = false;
            cutFinishedAt = Time.unscaledTime + settings.cut.finishDelaySeconds;
            instruction.text = "종이를 다 잘랐어요.";
        }

        private void SaveUndo()
        {
            if (undo.Count >= 16)
            {
                var versions = undo.ToArray();
                undo.Clear();
                for (int i = versions.Length - 2; i >= 0; i--) undo.Push(versions[i]);
            }
            undo.Push((Color32[])paintPixels.Clone());
        }

        private void UndoPaint()
        {
            if (!IsOpen || step != Step.Paint || undo.Count == 0) return;
            paintPixels = undo.Pop();
            painting = false;
            dirty = true;
        }

        private void ClearPaint()
        {
            if (!IsOpen || step != Step.Paint) return;
            SaveUndo();
            paintPixels = (Color32[])cleanPaper.Clone();
            painting = false;
            dirty = true;
        }

        private void AcceptPaint()
        {
            if (IsOpen && step == Step.Paint) StageCompleted();
        }

        private void PaintAt(Vector2 p)
        {
            int px = Mathf.FloorToInt((p.x - PaperRect.x) * PaintW / PaperRect.width);
            int py = Mathf.FloorToInt((p.y - PaperRect.y) * PaintH / PaperRect.height);
            int radius = settings.paint.brushRadius;
            var color = Pigments[pigment];
            for (int y = Mathf.Max(0, py - radius); y <= Mathf.Min(PaintH - 1, py + radius); y++)
            for (int x = Mathf.Max(0, px - radius); x <= Mathf.Min(PaintW - 1, px + radius); x++)
            {
                int i = y * PaintW + x, dx = x - px, dy = y - py;
                if (dx * dx + dy * dy > radius * radius || !paperMask[i] || aperture[i]) continue;
                paintPixels[i] = color;
            }
            dirty = true;
        }

        private void Repaint()
        {
            dirty = false;
            Color32 surface = new Color32(73, 63, 51, 255), grid = new Color32(82, 69, 55, 255);
            for (int y = 0; y < BoardH; y++)
            for (int x = 0; x < BoardW; x++)
                boardPixels[y * BoardW + x] = x % 22 == 0 || y % 22 == 0 ? grid : surface;
            if (outerCut != null)
            {
                bool cut = outerCut.Complete;
                bool vent = HolesComplete;
                Rect visiblePaper = cut ? PaperRect : StockRect;
                for (int y = (int)visiblePaper.y; y < visiblePaper.yMax; y++)
                for (int x = (int)visiblePaper.x; x < visiblePaper.xMax; x++)
                {
                    if (!PaperRect.Contains(new Vector2(x,y)))
                    {
                        int stockGrain = ((x * 97 ^ y * 47 ^ (x*y)) & 7) - 3;
                        boardPixels[y * BoardW + x] = new Color32(Grain(Cream.r,stockGrain),Grain(Cream.g,stockGrain),Grain(Cream.b,stockGrain),255);
                        continue;
                    }
                    int i = Mathf.Min(PaintH - 1, (int)((y - PaperRect.y) * PaintH / PaperRect.height)) * PaintW
                        + Mathf.Min(PaintW - 1, (int)((x - PaperRect.x) * PaintW / PaperRect.width));
                    if (vent && aperture[i]) continue;
                    if (paperMask[i]) boardPixels[y * BoardW + x] = paintPixels[i];
                    else if (!cut)
                    {
                        int grain = ((x * 97 ^ y * 47 ^ (x*y)) & 7) - 3;
                        boardPixels[y * BoardW + x] = new Color32(Grain(Cream.r,grain),Grain(Cream.g,grain),Grain(Cream.b,grain),255);
                    }
                }
            }
            if (step == Step.Cut)
            {
                void DrawTrack(CutTrack track)
                {
                    for (int i = 0; i < track.SegmentCount; i++)
                    {
                        if (!track.Marks[i]) continue;
                        Vector2 a = track.Points[i], b = track.Points[i+1];
                        Vector2 edge = (b-a).normalized;
                        edge = new Vector2(edge.y,-edge.x) * 1.5f;
                        Line(a+edge,b+edge,CutFiber,1);
                        Line(a,b,CutDone,1);
                    }
                }
                DrawTrack(outerCut);
                foreach (var track in innerCuts) DrawTrack(track);
                if (cutTipVisible)
                {
                    Dot(snappedCut, 6, CutGuide);
                    Dot(snappedCut, 4, CutLive);
                    Dot(snappedCut, 2, new Color32(255, 245, 207, 255));
                }
            }
            if (step == Step.Glue)
            {
                // Bare paper until the player actually attaches a piece. No guides or ghost slots.
                for (int i = 0; i < glued.Length; i++)
                    if (glued[i]) DrawBamboo(slots[i].from, slots[i].to, slots[i]);
                for (int i = 0; i < usedRibs.Length; i++)
                {
                    if (usedRibs[i] || draggedRib == i) continue;
                    Vector2 center = RackCenter(i), half = Vector2.up * (RackLength(i)/2);
                    DrawBamboo(center - half, center + half);
                }
                if (draggedRib >= 0)
                {
                    float theta = ribAngle*Mathf.Deg2Rad;
                    Vector2 half = new Vector2(Mathf.Cos(theta),Mathf.Sin(theta))*(RackLength(draggedRib)/2);
                    DrawBamboo(ribPointer - half, ribPointer + half);
                }
            }
            if (step == Step.Tie)
            {
                for (int i = 0; i < glued.Length; i++)
                    if (glued[i]) DrawBamboo(slots[i].from, slots[i].to, slots[i]);
                if (settings.connection.reel != null && settings.connection.reel.visible) DrawReel(settings.connection.reel.center);
                foreach (var line in settings.connection.fixedLines ?? Array.Empty<KiteCraftLine>())
                    DrawCord(line.from, line.to);
                for (int i = 0; i < tiedThreads.Length; i++)
                    if (tiedThreads[i]) DrawCord(wires[i].from, wires[i].to);
                foreach (var junction in settings.connection.junctions ?? Array.Empty<Vector2>())
                {
                    Dot(junction, 7, Ink); Dot(junction, 3, CordShadow);
                }
                if (tying && heldThread >= 0) DrawCord(wires[heldThread].from, threadPointer);
            }
            boardTexture.SetPixels32(boardPixels);
            boardTexture.Apply(false);
        }

        private void DrawBamboo(Vector2 a, Vector2 b, KiteCraftSlot slot = null)
        {
            Vector2 direction = (b-a).normalized;
            Vector2 edge = new Vector2(direction.y,-direction.x);
            int length = Mathf.Max(1,Mathf.CeilToInt(Vector2.Distance(a,b)));
            float width = slot?.width ?? 3f;
            for (int n=0;n<=length;n++)
            {
                float t=n/(float)length;
                Vector2 pt=Vector2.Lerp(a,b,t);
                pt.y += (slot?.bend ?? 0f) * 4f * t * (1f - t);
                float taper=Mathf.Min(1f,Mathf.Min(t,1f-t)*13f+.35f);
                int r=Mathf.Max(1,Mathf.RoundToInt(width*taper));
                Dot(pt,r,new Color32(136,109,61,255));
                Dot(pt+edge*1.4f,Mathf.Max(1,r-1),n%43<2 ? Wood : new Color32(213,186,119,255));
            }
        }

        private void DrawCord(Vector2 a, Vector2 b)
        {
            Line(a,b,CordShadow,2);
            Line(a+Vector2.up,b+Vector2.up,CottonCord,1);
        }

        private void DrawReel(Vector2 Reel)
        {
            // Open four-post wooden reel, low-sheen unbleached thread wrapped around the frame.
            for (int i=0;i<6;i++)
            {
                int x=-14+i*5;
                DrawCord(Reel+new Vector2(x-4,-11),Reel+new Vector2(x+3,12));
            }
            Line(Reel+new Vector2(-22,-15),Reel+new Vector2(22,-15),Wood,3);
            Line(Reel+new Vector2(-22,14),Reel+new Vector2(22,14),LightWood,3);
            Line(Reel+new Vector2(-17,-15),Reel+new Vector2(-17,14),Wood,3);
            Line(Reel+new Vector2(17,-15),Reel+new Vector2(17,14),Wood,3);
            Line(Reel+new Vector2(-12,-9),Reel+new Vector2(-12,19),LightWood,2);
            Line(Reel+new Vector2(20,-9),Reel+new Vector2(20,19),LightWood,2);
            Line(Reel+new Vector2(0,14),Reel+new Vector2(0,27),Wood,4);
        }

        private bool VisibleRibAt(Vector2 p)
        {
            // The front art remains exactly as painted; only ribs visible behind the hole are rendered.
            for (int i=0;i<glued.Length;i++)
            {
                if (!glued[i]) continue;
                Vector2 a = slots[i].from, delta = slots[i].to - a;
                float t = Mathf.Clamp01(Vector2.Dot(p - a, delta) / delta.sqrMagnitude);
                float radius = Mathf.Max(1f, slots[i].width * .8f);
                if ((p - (a + t * delta)).sqrMagnitude <= radius * radius) return true;
            }
            return false;
        }

        private void Dot(Vector2 p, int rad, Color32 c)
        {
            int u = Mathf.RoundToInt(p.x), v = Mathf.RoundToInt(p.y);
            for (int y = Mathf.Max(0, v - rad); y <= Mathf.Min(BoardH - 1, v + rad); y++)
            for (int x = Mathf.Max(0, u - rad); x <= Mathf.Min(BoardW - 1, u + rad); x++)
                if ((x - u) * (x - u) + (y - v) * (y - v) <= rad * rad) boardPixels[y * BoardW + x] = c;
        }

        private void Line(Vector2 a, Vector2 b, Color32 color, int rad, bool dotted = false)
        {
            int steps = Mathf.Max(1, Mathf.CeilToInt(Vector2.Distance(a, b)));
            for (int i = 0; i <= steps; i++)
                if (!dotted || i % 12 < 5) Dot(Vector2.Lerp(a, b, i / (float)steps), rad, color);
        }

        private Texture2D CreateKiteTexture()
        {
            // Crop the work board out, not the player art. The aperture stays transparent.
            var result = new Texture2D(PaintW, PaintH, TextureFormat.RGBA32, false);
            result.name = "Player-made painted kite";
            result.wrapMode = TextureWrapMode.Clamp;
            result.filterMode = FilterMode.Bilinear;
            var pixels = (Color32[])paintPixels.Clone();
            for (int i = 0; i < pixels.Length; i++)
            {
                if (!aperture[i] && paperMask[i]) continue;
                Vector2 pt = new(PaperRect.x+((i%PaintW)+.5f)*PaperRect.width/PaintW,
                                 PaperRect.y+((i/PaintW)+.5f)*PaperRect.height/PaintH);
                pixels[i] = aperture[i] && VisibleRibAt(pt) ? new Color32(161,132,76,255) : new Color32(0,0,0,0);
            }
            result.SetPixels32(pixels);
            result.Apply(false, false);
            return result;
        }

        private void Finish()
        {
            Texture2D result = CreateKiteTexture();
            var callback = complete;
            Close();
            callback?.Invoke(result);
        }

        private void Cancel()
        {
            var callback = cancel;
            Close();
            callback?.Invoke();
        }

        public void Close()
        {
            if (!IsOpen) return;
            canvas.gameObject.SetActive(false);
            Destroy(canvas.gameObject);
            canvas = null;
            if (boardTexture != null) Destroy(boardTexture);
            if (temporaryFont != null) Destroy(temporaryFont);
            boardTexture = null;
            temporaryFont = null;
            boardPixels = null;
            paintPixels = null;
            cleanPaper = null;
            aperture = paperMask = null;
            complete = null;
            cancel = null;
            stageDone = null;
            waiting = false;
            settings = null;
            pieces = null;
            slots = null;
            wires = null;
            slotDeps = wireDeps = null;
            usedRibs = glued = tiedThreads = null;
            outerCut = null;
            innerCuts = null;
            undo.Clear();
            Cursor.lockState = priorLock;
            Cursor.visible = priorVisible;
        }

        private void OnDisable() => Close();
    }
}
