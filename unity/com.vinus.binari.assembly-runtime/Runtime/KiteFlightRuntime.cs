using System;
using UnityEngine;

namespace Vinus.Binari.Runtime
{
    public enum KiteFlightOutcome { Completed, Failed, Cancelled }
    public enum KiteFlightFailure { None, Stall, TipOver, AnchorLost }
    public enum KiteWindPhase { Rising, HighHold, Falling, LowHold }

    [Serializable]
    public sealed class KiteWindSettings
    {
        public float baseWind = 1.15f;
        public float gustStrength = .44f;
        /// <summary>Zero generates a fresh seed. Nonzero reproduces the same wind waves.</summary>
        public int seed;
        /// <summary>World yaw in degrees. Zero sends the kite generally along +Z.</summary>
        public float headingDegrees;
        public Vector2 riseRange = new Vector2(1.7f, 2.6f);
        public Vector2 highHoldRange = new Vector2(3.2f, 4.3f);
        public Vector2 fallRange = new Vector2(1.6f, 2.4f);
        public Vector2 lowHoldRange = new Vector2(1.3f, 2.3f);

        internal KiteWindSettings Copy() => (KiteWindSettings)MemberwiseClone();

        internal bool Valid()
        {
            return InRange(baseWind, 0f, 20f) && InRange(gustStrength, 0f, 20f)
                && InRange(headingDegrees, -360f, 360f)
                && TimeRange(riseRange) && TimeRange(highHoldRange)
                && TimeRange(fallRange) && TimeRange(lowHoldRange);
        }

        private static bool TimeRange(Vector2 range) =>
            InRange(range.x, .3f, 60f) && InRange(range.y, range.x, 60f);

        internal static bool InRange(float value, float lo, float hi) =>
            !float.IsNaN(value) && !float.IsInfinity(value) && value >= lo && value <= hi;
    }

    [Serializable]
    public sealed class KiteFlightSettings
    {
        public KiteWindSettings wind = new KiteWindSettings();
        public float minLineLength = 2.2f;
        public float maxLineLength = 11f;
        public float launchLineLength = 3.6f;
        public float reelSpeed = 2.4f;
        public float payOutSpeed = 2.1f;
        public float liftWindThreshold = 1.08f;
        public float tipLimit = 55f;
        public float tipHoldSeconds = .65f;
        public float finishAltitude = 3.65f;
        public float finishHoldSeconds = 2.2f;
        public float kiteSize = 1.9f;
        public Vector3 anchorOffset;
        public bool showWindTraces = true;

        internal KiteFlightSettings Copy()
        {
            var copy = (KiteFlightSettings)MemberwiseClone();
            copy.wind = wind.Copy();
            return copy;
        }

        public bool TryValidate(out string error)
        {
            error = null;
            if (wind == null || !wind.Valid()) error = "kite.flight.wind.invalid";
            else if (!KiteWindSettings.InRange(minLineLength, .5f, 100f)
                || !KiteWindSettings.InRange(maxLineLength, minLineLength + .01f, 100f)
                || !KiteWindSettings.InRange(launchLineLength, minLineLength, maxLineLength)
                || !KiteWindSettings.InRange(reelSpeed, .1f, 30f)
                || !KiteWindSettings.InRange(payOutSpeed, .1f, 30f)) error = "kite.flight.line.invalid";
            else if (!KiteWindSettings.InRange(liftWindThreshold, .2f, 20f)
                || !KiteWindSettings.InRange(tipLimit, 25f, 75f)
                || !KiteWindSettings.InRange(tipHoldSeconds, .1f, 20f)) error = "kite.flight.response.invalid";
            else if (!KiteWindSettings.InRange(finishAltitude, .5f, maxLineLength - .01f)
                || !KiteWindSettings.InRange(finishHoldSeconds, .1f, 60f)) error = "kite.flight.finish.invalid";
            else if (!KiteWindSettings.InRange(kiteSize, .1f, 20f)
                || !KiteWindSettings.InRange(anchorOffset.x, -100f, 100f)
                || !KiteWindSettings.InRange(anchorOffset.y, -100f, 100f)
                || !KiteWindSettings.InRange(anchorOffset.z, -100f, 100f)) error = "kite.flight.visual.invalid";
            return error == null;
        }
    }

    public readonly struct KiteFlightResult
    {
        public KiteFlightOutcome Outcome { get; }
        public KiteFlightFailure Failure { get; }
        /// <summary>The exact caller-owned crafting texture, never cloned or destroyed by flight.</summary>
        public Texture2D Texture { get; }
        public float ElapsedSeconds { get; }
        public float Altitude { get; }
        public float LineLength { get; }

        internal KiteFlightResult(KiteFlightOutcome outcome, KiteFlightFailure failure,
            Texture2D texture, float elapsed, float altitude, float lineLength)
        {
            Outcome = outcome;
            Failure = failure;
            Texture = texture;
            ElapsedSeconds = elapsed;
            Altitude = altitude;
            LineLength = lineLength;
        }
    }

    /// <summary>Scene-independent world-space kite, with wind, line and a retained craft result.</summary>
    [DisallowMultipleComponent]
    public sealed class KiteFlightRuntime : MonoBehaviour
    {
        private KiteFlightSettings active = new KiteFlightSettings();
        private Quaternion heading = Quaternion.identity;
        private Quaternion inverseHeading = Quaternion.identity;
        public Camera RenderCamera { get; set; }

        private float minLineLength => active.minLineLength;
        private float maxLineLength => active.maxLineLength;
        private float launchLineLength => active.launchLineLength;
        private float reelSpeed => active.reelSpeed;
        private float payOutSpeed => active.payOutSpeed;
        private float liftWindThreshold => active.liftWindThreshold;
        private float tipLimit => active.tipLimit;
        private float tipHoldSeconds => active.tipHoldSeconds;
        private float finishAltitude => active.finishAltitude;
        private float finishHoldSeconds => active.finishHoldSeconds;
        private float kiteSize => active.kiteSize;
        private Vector3 anchorOffset => active.anchorOffset;
        private bool showWindTraces => active.showWindTraces;
        private float baseWind => active.wind.baseWind;
        private float gustStrength => active.wind.gustStrength;
        private int windSeed => active.wind.seed;
        private Vector2 riseRange => active.wind.riseRange;
        private Vector2 highHoldRange => active.wind.highHoldRange;
        private Vector2 fallRange => active.wind.fallRange;
        private Vector2 lowHoldRange => active.wind.lowHoldRange;

        private const float MaxSubstep = 1f / 90f;
        private const int RopeSegments = 81;
        private const float ReelRadius = .14f;
        private static readonly Vector2[] BridlePins =
        {
            new Vector2(-.448f, .469f), new Vector2(.448f, .469f),
            new Vector2(0f, -.007f), new Vector2(0f, -.247f)
        };
        private static readonly Color Cotton = new Color(.93f, .89f, .79f, 1f);
        private static readonly Color CottonShadow = new Color(.67f, .62f, .53f, .94f);

        private Transform anchor;
        private Action<KiteFlightResult> reportResult;
        private uint attemptVersion;
        private Vector3 position, velocity, wind;
        private float lineLength, flightTime, stableFor, groundedFor, bank, tension;
        private float slack, tipFor, crashFor;
        private bool crashing;
        private KiteFlightFailure failureCause;
        private System.Random windRandom;
        private float waveStart, riseDuration, highDuration, fallDuration, lowDuration;
        private float lowBefore, highWind, lowAfter, sideBefore, sidePeak;
        public KiteWindPhase CurrentWindPhase { get; private set; }
        private GameObject world;
        private SpriteRenderer kite;
        private Sprite sprite;
        private LineRenderer rope, twist;
        private LineRenderer[] bridle;
        private Transform reelFrame;
        private float reelAngle, priorLineLength;
        private LineRenderer[] windTraces;
        private Material lineMaterial;

        public bool IsFlying { get; private set; }
        public bool HasCompleted { get; private set; }
        public bool HasFailed { get; private set; }
        public bool IsCrashing => crashing;
        public SpriteRenderer FlightVisual => kite;
        public KiteFlightFailure FailureCause => failureCause;
        public float Bank => bank;
        public bool WindSupportsPayout => wind.z >= liftWindThreshold;
        public float WindStrengthFraction => Mathf.Clamp01(wind.z / Mathf.Max(liftWindThreshold+.1f,baseWind+gustStrength*1.5f));
        public Texture2D LastTexture { get; private set; }
        public Vector3 TargetPosition => position;
        public Vector3 WorldWind => heading * wind;
        public Vector3 LocalWind => wind;
        public float Slack => slack;
        public float Tension => tension;
        public float ElapsedSeconds => flightTime;
        public float LineLength => lineLength;
        public int BridleAttachmentCount => bridle?.Length ?? 0;
        public Transform WoodenReel => reelFrame;
        public float ReelAngle => reelAngle;
        public float Altitude => anchor != null ? position.y - HandPosition.y : 0f;
        public float StableProgress => Mathf.Clamp01(stableFor / Mathf.Max(0.1f, finishHoldSeconds));

        private Vector3 HandPosition => anchor.TransformPoint(anchorOffset);

        /// <summary>Starts an attempt. Input and progression remain owned by the host.</summary>
        public bool TryBegin(Texture2D paintedKite, Transform anchor, KiteFlightSettings settings,
            Action<KiteFlightResult> onResult, out string error)
        {
            if (paintedKite == null || anchor == null)
            {
                error = "kite.flight.missing_texture_or_anchor";
                return false;
            }
            if (settings == null)
            {
                error = "kite.flight.missing_settings";
                return false;
            }
            if (!settings.TryValidate(out error)) return false;
            if (IsFlying)
            {
                error = "kite.flight.already_running";
                return false;
            }

            ClearFlight();
            this.anchor = anchor;
            active = settings.Copy();
            heading = Quaternion.AngleAxis(active.wind.headingDegrees, Vector3.up);
            inverseHeading = Quaternion.Inverse(heading);
            LastTexture = paintedKite;
            reportResult = onResult;
            IsFlying = true;
            HasCompleted = false;
            flightTime = 0f;
            stableFor = 0f;
            groundedFor = slack = tipFor = crashFor = 0f;
            crashing = HasFailed = false;
            failureCause = KiteFlightFailure.None;
            bank = 0f;
            tension = 0f;
            ResetWaves();
            wind = SampleWind(0f);
            Relaunch();
            reelAngle = 0f;
            priorLineLength = lineLength;
            CreateVisuals();
            UpdateVisuals();
            return true;
        }

        /// <summary>Shared by player input and smoke tests. Positive reel takes line in; negative pays out.</summary>
        public void StepFlight(float deltaTime, float steer, float reel)
        {
            if (!IsFlying || deltaTime <= 0f || float.IsNaN(deltaTime) || float.IsInfinity(deltaTime)) return;
            if (anchor == null) { Finish(KiteFlightOutcome.Failed, KiteFlightFailure.AnchorLost); return; }
            steer = float.IsNaN(steer) ? 0f : Mathf.Clamp(steer, -1f, 1f);
            reel = float.IsNaN(reel) ? 0f : Mathf.Clamp(reel, -1f, 1f);
            uint version = attemptVersion;
            float remaining = Mathf.Min(deltaTime, 0.125f);
            while (remaining > 0.00001f)
            {
                float dt = Mathf.Min(MaxSubstep, remaining);
                remaining -= dt;
                if (crashing) StepCrash(dt); else Integrate(dt, steer, reel);
                if (!IsFlying || attemptVersion != version) return;
                if (stableFor >= Mathf.Max(0.1f, finishHoldSeconds)) break;
            }
            UpdateVisuals();

            if (stableFor >= Mathf.Max(0.1f, finishHoldSeconds))
            {
                Finish(KiteFlightOutcome.Completed, KiteFlightFailure.None);
            }
        }

        public void Abort()
        {
            if (IsFlying) Finish(KiteFlightOutcome.Cancelled, KiteFlightFailure.None);
        }

        private void Finish(KiteFlightOutcome outcome, KiteFlightFailure failure)
        {
            var callback = reportResult;
            var result = new KiteFlightResult(outcome, failure, LastTexture, flightTime, Altitude, lineLength);
            if (outcome == KiteFlightOutcome.Completed)
            {
                IsFlying = false;
                HasCompleted = true;
                reportResult = null;
            }
            else
            {
                ClearFlight();
                HasFailed = outcome == KiteFlightOutcome.Failed;
                failureCause = failure;
            }
            callback?.Invoke(result);
        }

        public void ClearFlight()
        {
            attemptVersion++;
            IsFlying = false;
            HasCompleted = HasFailed = false;
            crashing = false;
            failureCause = KiteFlightFailure.None;
            LastTexture = null;
            anchor = null;
            reportResult = null;
            if (world != null)
            {
                world.SetActive(false);
                Destroy(world);
            }
            if (sprite != null) Destroy(sprite);
            if (lineMaterial != null) Destroy(lineMaterial);
            world = null;
            sprite = null;
            lineMaterial = null;
            kite = null;
            rope = twist = null;
            bridle = null;
            reelFrame = null;
            windTraces = null;
        }

        private void OnDestroy() => ClearFlight();

        private void Relaunch()
        {
            lineLength = Mathf.Clamp(launchLineLength, minLineLength, Mathf.Max(minLineLength, maxLineLength));
            position = HandPosition + heading * new Vector3(0f, 0.72f, Mathf.Min(1.75f, lineLength * 0.72f));
            velocity = heading * new Vector3(0f, 0.26f, 0.20f);
            groundedFor = 0f;
        }

        private void ResetWaves()
        {
            int seed = windSeed != 0 ? windSeed : unchecked(Environment.TickCount * 397 ^ GetInstanceID());
            windRandom = new System.Random(seed);
            waveStart = 0f;
            lowAfter = Mathf.Max(.2f, baseWind-gustStrength*.5f);
            sidePeak = 0f;
            NextWave();
        }

        private float DrawRange(Vector2 range) =>
            Mathf.Max(.3f,Mathf.Lerp(Mathf.Min(range.x,range.y),Mathf.Max(range.x,range.y),(float)windRandom.NextDouble()));

        private void NextWave()
        {
            lowBefore = lowAfter;
            lowAfter = Mathf.Max(.2f,baseWind-gustStrength*DrawRange(new Vector2(.72f,1.04f)));
            highWind = Mathf.Max(lowBefore+.05f,baseWind+gustStrength*DrawRange(new Vector2(.62f,1.24f)));
            sideBefore = sidePeak*.38f;
            sidePeak = (windRandom.Next(2)==0 ? -1f : 1f) *
                Mathf.Lerp(.48f,1.64f,(float)windRandom.NextDouble()) * (gustStrength/.44f);
            riseDuration = DrawRange(riseRange);
            highDuration = DrawRange(highHoldRange);
            fallDuration = DrawRange(fallRange);
            lowDuration = DrawRange(lowHoldRange);
        }

        private static float Ease(float t) => Mathf.SmoothStep(0f,1f,t);

        private Vector3 SampleWind(float t)
        {
            // Four rounded time segments; the held sections are deliberately steady and readable.
            float age = t - waveStart;
            float duration = riseDuration+highDuration+fallDuration+lowDuration;
            while (age >= duration)
            {
                waveStart += duration;
                NextWave();
                age = t-waveStart;
                duration = riseDuration+highDuration+fallDuration+lowDuration;
            }
            float forward, side;
            if (age < riseDuration)
            {
                float blend=Ease(age/riseDuration);
                forward=Mathf.Lerp(lowBefore,highWind,blend);
                side=Mathf.Lerp(sideBefore,sidePeak,blend);
                CurrentWindPhase=KiteWindPhase.Rising;
            }
            else if ((age-=riseDuration) < highDuration)
            {
                forward=highWind; side=sidePeak; CurrentWindPhase=KiteWindPhase.HighHold;
            }
            else if ((age-=highDuration) < fallDuration)
            {
                float blend=Ease(age/fallDuration);
                forward=Mathf.Lerp(highWind,lowAfter,blend);
                side=Mathf.Lerp(sidePeak,sidePeak*.38f,blend);
                CurrentWindPhase=KiteWindPhase.Falling;
            }
            else { forward=lowAfter; side=sidePeak*.38f; CurrentWindPhase=KiteWindPhase.LowHold; }
            return new Vector3(side,(forward-baseWind)*.28f,forward);
        }

        private void Integrate(float dt, float steer, float reel)
        {
            flightTime += dt;
            Vector3 hand = HandPosition;
            wind = SampleWind(flightTime);

            float reelMeters = reel * (reel >= 0f ? reelSpeed : payOutSpeed);
            float priorLength = lineLength;
            lineLength = Mathf.Clamp(lineLength - reelMeters * dt, minLineLength, Mathf.Max(minLineLength, maxLineLength));
            float paid = Mathf.Max(0f,lineLength-priorLength);
            float reeled = Mathf.Max(0f,priorLength-lineLength);
            float supportingWind = Mathf.InverseLerp(liftWindThreshold - .25f,liftWindThreshold + .24f,wind.z);
            // Wind-starved line turns into slack instead of lift. Winding and strong wind recover tension.
            slack = Mathf.Clamp(slack + paid*(1f-supportingWind)*1.22f - reeled*.9f
                - supportingWind*.92f*dt,0f,4.5f);

            Vector3 relative = inverseHeading * (position - hand);
            Vector3 localVelocity = inverseHeading * velocity;
            float effectiveLine = Mathf.Max(minLineLength,lineLength - slack*.85f);
            float altitudeAim = effectiveLine * Mathf.Lerp(.26f,.57f,supportingWind)
                + wind.y * 1.45f + Mathf.Max(0f,reel)*.23f - slack*.84f;
            float zAim = effectiveLine*.79f + wind.z*.44f;
            float steeringAccel = steer * 5.3f;
            float centerBias = relative.x * .83f;
            Vector3 acceleration = new Vector3(steeringAccel + wind.x * 4.3f - centerBias,
                (altitudeAim - relative.y) * 3.4f + wind.y * 1.7f - Mathf.Abs(relative.x) * .18f,
                (zAim - relative.z) * 3.1f + wind.z * .75f);
            acceleration -= new Vector3(localVelocity.x * 1.85f, localVelocity.y * 2.45f, localVelocity.z * 2.1f);

            velocity += heading * acceleration * dt;
            position += velocity * dt;

            Vector3 offset = position - hand;
            float distance = offset.magnitude;
            tension = Mathf.Clamp01((distance / Mathf.Max(.1f, lineLength) - .69f) / .31f);
            if (distance > lineLength)
            {
                Vector3 direction = offset / distance;
                position = hand + direction * lineLength;
                float outVelocity = Vector3.Dot(velocity, direction);
                if (outVelocity > 0f) velocity -= direction * outVelocity;
            }

            // A weak-wind stall costs altitude. Repeatedly spilling line all the way to the ground ends the attempt.
            if (position.y < hand.y - .44f)
            {
                position.y = hand.y - .44f;
                if (velocity.y < 0f) velocity.y = 0f;
                groundedFor += dt;
                if (groundedFor >= .8f)
                {
                    BeginCrash(KiteFlightFailure.Stall);
                    return;
                }
            }
            else groundedFor = 0f;

            localVelocity = inverseHeading * velocity;
            float wantedBank = Mathf.Clamp(-steer * 56f - localVelocity.x * 4f - wind.x * 35f, -82f, 82f);
            bank = Mathf.Lerp(bank, wantedBank, 1f - Mathf.Exp(-dt * 5.8f));
            tipFor = Mathf.Abs(bank) >= tipLimit ? tipFor+dt : Mathf.Max(0f,tipFor-dt*2.1f);
            if (tipFor >= tipHoldSeconds)
            {
                BeginCrash(KiteFlightFailure.TipOver);
                return;
            }

            float centered = Mathf.Abs((inverseHeading * (position - hand)).x);
            bool isStable = position.y - hand.y >= finishAltitude
                && centered <= 2.0f
                && Mathf.Abs(localVelocity.x) <= 1.65f
                && Mathf.Abs(velocity.y) <= 1.55f
                && tension >= .36f && Mathf.Abs(bank) < 31f;
            stableFor = isStable ? stableFor + dt : Mathf.Max(0f, stableFor - dt * .72f);
        }

        private void BeginCrash(KiteFlightFailure cause)
        {
            crashing = true;
            crashFor = stableFor = 0f;
            failureCause = cause;
        }

        private void StepCrash(float dt)
        {
            flightTime += dt;
            crashFor += dt;
            float sign = bank < 0f ? -1f : 1f;
            bank = Mathf.MoveTowards(bank,sign*96f,dt*100f);
            position += heading * new Vector3(-sign*.8f,-(1.6f+5f*crashFor),.27f)*dt;
            position.y = Mathf.Max(HandPosition.y-.62f,position.y);
            tension = Mathf.MoveTowards(tension,0f,dt*2.8f);
            if (position.y > HandPosition.y-.6f && crashFor < 1.2f) return;
            Finish(KiteFlightOutcome.Failed, failureCause);
        }

        private void CreateVisuals()
        {
            world = new GameObject("Kite Flight — World");
            world.transform.SetParent(transform, false);
            var kiteObject = new GameObject("Crafted Kite");
            kiteObject.transform.SetParent(world.transform, false);
            kite = kiteObject.AddComponent<SpriteRenderer>();
            float pixelsPerUnit = Mathf.Max(LastTexture.width, LastTexture.height) / Mathf.Max(kiteSize, .1f);
            sprite = Sprite.Create(LastTexture, new Rect(0, 0, LastTexture.width, LastTexture.height),
                new Vector2(.5f, .5f), pixelsPerUnit, 0, SpriteMeshType.FullRect);
            kite.sprite = sprite;
            kite.sortingOrder = 7;

            Shader shader = Shader.Find("Sprites/Default");
            if (shader == null) shader = Shader.Find("Universal Render Pipeline/Unlit");
            if (shader == null) shader = Shader.Find("Unlit/Color");
            if (shader != null)
            {
                lineMaterial = new Material(shader) { hideFlags = HideFlags.DontSave };
                if (lineMaterial.HasProperty("_Color")) lineMaterial.SetColor("_Color", Color.white);
                if (lineMaterial.HasProperty("_BaseColor")) lineMaterial.SetColor("_BaseColor", Color.white);
            }

            rope = MakeLine("Kite String — Matte Cotton Core", RopeSegments, .019f, CottonShadow, 8);
            twist = MakeLine("Kite String — Cotton Twist", RopeSegments, .012f, Cotton, 9);
            bridle = new LineRenderer[BridlePins.Length];
            for (int i = 0; i < bridle.Length; i++)
                bridle[i] = MakeLine("Four-point Bridle " + (i + 1), 3, .017f, Cotton, 9);
            CreateWoodenReel();
            if (!showWindTraces) return;
            windTraces = new LineRenderer[5];
            for (int i = 0; i < windTraces.Length; i++)
                windTraces[i] = MakeLine("Wind Trace " + i, 8, .030f, new Color(.86f, .97f, 1f, .26f), 2);
        }

        private LineRenderer MakeLine(string resourceName, int points, float width, Color shade, int order)
        {
            var node = new GameObject(resourceName);
            node.transform.SetParent(world.transform, false);
            var line = node.AddComponent<LineRenderer>();
            line.useWorldSpace = true;
            line.alignment = LineAlignment.View;
            line.positionCount = points;
            line.startWidth = width;
            line.endWidth = width * .55f;
            line.startColor = shade;
            line.endColor = new Color(shade.r, shade.g, shade.b, shade.a * .65f);
            line.numCapVertices = 2;
            line.sortingOrder = order;
            if (lineMaterial != null) line.sharedMaterial = lineMaterial;
            return line;
        }

        private void CreateWoodenReel()
        {
            var reel = new GameObject("Wooden Four-post Eolle");
            reel.transform.SetParent(world.transform, false);
            reelFrame = reel.transform;

            var pinWood = new Color(.59f, .37f, .22f, 1f);
            var endWood = new Color(.72f, .48f, .27f, 1f);
            const float half = .22f;
            var corners = new[]
            {
                new Vector2(-ReelRadius, -ReelRadius), new Vector2(-ReelRadius, ReelRadius),
                new Vector2(ReelRadius, ReelRadius), new Vector2(ReelRadius, -ReelRadius)
            };
            for (int i = 0; i < corners.Length; i++)
            {
                Vector2 uv = corners[i];
                SetReelPiece("Wooden post " + (i + 1), .052f, pinWood,
                    new Vector3(-half, uv.x, uv.y), new Vector3(half, uv.x, uv.y));
            }
            foreach (float x in new[] { -half, half })
            {
                SetReelPiece("Reel end crosspiece vertical", .058f, endWood,
                    new Vector3(x, -.175f, -.175f), new Vector3(x, .175f, .175f));
                SetReelPiece("Reel end crosspiece horizontal", .058f, endWood,
                    new Vector3(x, -.175f, .175f), new Vector3(x, .175f, -.175f));
            }
            SetReelPiece("Wooden axle and handle", .067f, pinWood,
                new Vector3(-.39f, 0f, 0f), new Vector3(.39f, 0f, 0f));

            // Closely spaced, visible cotton turns leave the open rectangular wooden frame legible.
            for (int i = 0; i < 9; i++)
            {
                const float r = ReelRadius + .020f;
                float x = -.095f + i * .024f;
                SetReelPiece("Cotton turn " + (i + 1), .012f, i % 3 == 0 ? CottonShadow : Cotton,
                    new Vector3(x, -r, -r), new Vector3(x, -r, r),
                    new Vector3(x + .005f, r, r), new Vector3(x + .008f, r, -r),
                    new Vector3(x + .012f, -r, -r));
            }
        }

        private void SetReelPiece(string label, float width, Color color, params Vector3[] points)
        {
            var piece = MakeLine(label, points.Length, width, color, 9);
            piece.transform.SetParent(reelFrame, false);
            piece.useWorldSpace = false;
            piece.endWidth = width;
            piece.endColor = color;
            piece.SetPositions(points);
        }

        private Vector3 DrawBridle(Transform frame)
        {
            float halfWidth = sprite.bounds.size.x;
            float halfHeight = sprite.bounds.size.y;
            var junction = frame.TransformPoint(new Vector3(0f, .09f * halfHeight, -.32f));
            for (int i = 0; i < BridlePins.Length; i++)
            {
                Vector2 pin = BridlePins[i];
                Vector3 at = frame.TransformPoint(new Vector3(pin.x * halfWidth, pin.y * halfHeight, -.014f));
                bridle[i].SetPosition(0, at);
                bridle[i].SetPosition(1, Vector3.Lerp(at, junction, .55f));
                bridle[i].SetPosition(2, junction);
            }
            return junction;
        }

        private Vector3 DrawReel(Vector3 hand, Vector3 junction)
        {
            // Half-width is deliberately small enough to read against the launcher's hands.
            Vector3 toward = (junction - hand).normalized;
            Vector3 reelCenter = hand - toward * .24f;
            reelAngle = Mathf.Repeat(reelAngle + (lineLength - priorLineLength)
                * Mathf.Rad2Deg / (ReelRadius * 1.10f), 360f);
            priorLineLength = lineLength;
            Vector3 heading = toward;
            heading.y = 0f;
            if (heading.sqrMagnitude < .0001f) heading = anchor.forward;
            reelFrame.SetPositionAndRotation(reelCenter,
                Quaternion.LookRotation(heading, Vector3.up) *
                Quaternion.AngleAxis(12f, Vector3.forward) * Quaternion.AngleAxis(reelAngle, Vector3.right));
            return reelCenter + toward * (ReelRadius + .031f);
        }

        private void UpdateVisuals()
        {
            if (kite == null || anchor == null) return;
            var camera = RenderCamera != null ? RenderCamera : Camera.main;
            Quaternion billboard = camera == null ? Quaternion.identity : Quaternion.LookRotation(camera.transform.forward, Vector3.up);
            kite.transform.SetPositionAndRotation(position,
                billboard * Quaternion.Euler(0f, 0f, bank + Mathf.Sin(flightTime * 4f) * wind.y * 11f));

            Vector3 hand = HandPosition;
            Vector3 tiePoint = DrawBridle(kite.transform);
            Vector3 launch = DrawReel(hand, tiePoint);
            Vector3 sideways = camera != null ? camera.transform.right : Vector3.right;
            float sag = Mathf.Lerp(Mathf.Min(1.1f, .15f + lineLength * .1f), .045f, tension);
            for (int i = 0; i < RopeSegments; i++)
            {
                float u = i / (float)(RopeSegments - 1);
                float arc = 4f * u * (1f - u);
                Vector3 point = Vector3.Lerp(launch, tiePoint, u);
                point.y -= sag * arc;
                point += heading * Vector3.right * (wind.x * .34f * arc);
                rope.SetPosition(i, point);
                float quietEnds = Mathf.Min(1f, Mathf.Min(u, 1f - u) * 16f);
                float weave = Mathf.Sin(u * Mathf.PI * 40f * Mathf.Sqrt(Mathf.Max(1f, lineLength / 4f)));
                twist.SetPosition(i, point + sideways * (.006f * weave * quietEnds));
            }

            if (windTraces == null) return;
            for (int i = 0; i < windTraces.Length; i++)
            {
                float age = Mathf.Repeat(flightTime * (.31f + .05f * wind.z) + i * .219f, 1f);
                float x = (i - 2) * .94f + age * wind.x * 2.6f;
                float y = .35f + (i % 3) * .67f;
                float z = .18f + age * 5.2f + i * .40f;
                Vector3 head = hand + heading * new Vector3(x, y, z);
                float opacity = Mathf.Sin(age * Mathf.PI) * Mathf.Lerp(.08f,.34f,WindStrengthFraction);
                LineRenderer trace = windTraces[i];
                trace.startColor = new Color(.88f, .97f, 1f, 0f);
                trace.endColor = new Color(.88f, .97f, 1f, opacity);
                for (int j = 0; j < trace.positionCount; j++)
                {
                    float u = j / (float)(trace.positionCount - 1);
                    trace.SetPosition(j, head - (1f - u) * (heading * new Vector3(wind.x * .68f, 0f, .61f + wind.z * .34f))
                        + Vector3.up * (Mathf.Sin(u * Mathf.PI + i) * .068f));
                }
            }
        }
    }
}
