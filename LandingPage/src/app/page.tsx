"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import {
  IconShield, IconChart, IconLock, IconPackage, IconBreaking,
  IconClock, IconBrain, IconCheck, IconCircleFilled, IconZap, IconDiamond,
} from "./icons";

/* ------------------------------------------------------------------ */
/*  WebGL Shader Background                                           */
/* ------------------------------------------------------------------ */
function ShaderBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rawGl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
    if (!rawGl || !(rawGl instanceof WebGLRenderingContext)) return;
    const gl: WebGLRenderingContext = rawGl;

    let mouseX = 0.5,
      mouseY = 0.5;
    const onMouseMove = (e: MouseEvent) => {
      mouseX = e.clientX / window.innerWidth;
      mouseY = 1.0 - e.clientY / window.innerHeight;
    };
    document.addEventListener("mousemove", onMouseMove);

    function resize() {
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio, 1.5);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width = window.innerWidth + "px";
      canvas.style.height = window.innerHeight + "px";
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    resize();
    window.addEventListener("resize", resize);

    const vs = `attribute vec2 a_pos; void main(){ gl_Position=vec4(a_pos,0.,1.); }`;
    const fs = `
      precision highp float;
      uniform float u_time;
      uniform vec2 u_res;
      uniform vec2 u_mouse;
      uniform float u_scroll;
      #define PI 3.14159265
      float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
      }
      float fbm(vec2 p){
        float v=0., a=0.5;
        mat2 rot=mat2(0.8,-0.6,0.6,0.8);
        for(int i=0;i<6;i++){ v+=a*noise(p); p=rot*p*2.; a*=0.5; }
        return v;
      }
      float glitch(float t){
        return 0.;
      }
      void main(){
        vec2 uv=gl_FragCoord.xy/u_res;
        float asp=u_res.x/u_res.y;
        vec2 p=vec2(uv.x*asp,uv.y);
        float t=u_time*0.12;
        float scroll=u_scroll*0.00025;
        vec2 mp=vec2(u_mouse.x*asp,u_mouse.y);
        float md=length(p-mp);
        float mInfluence=smoothstep(0.6,0.0,md)*0.15;
        float warp1=fbm(p*1.8+vec2(t*0.4,scroll));
        float warp2=fbm(p*2.5+vec2(-t*0.3,t*0.2+scroll));
        vec2 warpOff=vec2(warp1-0.5,warp2-0.5)*0.25;
        warpOff+=vec2(mInfluence*sin(t*3.),mInfluence*cos(t*2.5));
        vec2 wp=p+warpOff;
        float n1=fbm(wp*1.5+vec2(t*0.2,scroll*0.5));
        float n2=fbm(wp*3.+vec2(-t*0.15,t*0.3));
        float n3=fbm(wp*5.+vec2(t*0.4,-t*0.2));
        float combined=n1*0.55+n2*0.3+n3*0.15;
        float g=glitch(u_time);
        if(g>0.){
          float tearY=hash(vec2(floor(u_time*30.),0.))*1.;
          float tearH=0.02+hash(vec2(floor(u_time*25.),5.))*0.06;
          if(abs(uv.y-tearY)<tearH){
            float shift=(hash(vec2(floor(u_time*40.),uv.y*100.))-0.5)*0.08*g;
            combined=fbm((wp+vec2(shift,0.))*2.+t);
          }
          float blockY=floor(uv.y*30.)/30.;
          if(hash(vec2(blockY,floor(u_time*20.)))>0.85){ combined+=0.15*g; }
        }
        vec3 c1=vec3(0.0,0.95,0.64);
        vec3 c2=vec3(0.0,0.25,0.4);
        vec3 c3=vec3(0.02,0.025,0.04);
        vec3 c4=vec3(0.05,0.0,0.12);
        vec3 color=mix(c3,c4,smoothstep(0.3,0.7,uv.x+uv.y*0.5));
        color=mix(color,c2,smoothstep(-0.1,0.35,combined));
        color=mix(color,c1,smoothstep(0.45,0.75,combined)*0.12);
        color+=c1*smoothstep(0.5,0.0,md)*0.06;
        if(g>0.3){
          float caStr=g*0.008;
          float rN=fbm((wp+vec2(caStr,0.))*2.);
          float bN=fbm((wp-vec2(caStr,0.))*2.);
          color.r+=rN*0.06*g;
          color.b+=bN*0.04*g;
        }
        float scan=0.;
        float flicker=0.;
        float vig=1.-smoothstep(0.2,1.3,length(uv-0.5)*1.5);
        color*=vig;
        float grain=(hash(uv*u_time*100.)-0.5)*0.025;
        color+=grain;
        gl_FragColor=vec4(color,1.);
      }
    `;

    function compile(type: number, src: string) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    }

    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );
    const aPos = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uTime = gl.getUniformLocation(prog, "u_time");
    const uRes = gl.getUniformLocation(prog, "u_res");
    const uMouse = gl.getUniformLocation(prog, "u_mouse");
    const uScroll = gl.getUniformLocation(prog, "u_scroll");

    let scrollY = 0;
    const onScroll = () => {
      scrollY = window.scrollY;
    };
    window.addEventListener("scroll", onScroll);

    let animId: number;
    function render(t: number) {
      gl.uniform1f(uTime, t * 0.001);
      gl.uniform2f(uRes, canvas!.width, canvas!.height);
      gl.uniform2f(uMouse, mouseX, mouseY);
      gl.uniform1f(uScroll, scrollY);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      animId = requestAnimationFrame(render);
    }
    animId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(animId);
      document.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return <canvas ref={canvasRef} id="shader-bg" />;
}

/* ------------------------------------------------------------------ */
/*  Glitch Overlay                                                    */
/* ------------------------------------------------------------------ */
function GlitchOverlay() {
  return null;
}

/* ------------------------------------------------------------------ */
/*  Main Page Component                                               */
/* ------------------------------------------------------------------ */
export default function LandingPage() {
  const [navScrolled, setNavScrolled] = useState(false);
  const scoreRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const scoreAnimated = useRef(false);

  // GSAP initialization
  useEffect(() => {
    let gsapModule: typeof import("gsap") | null = null;
    let ScrollTriggerModule: typeof import("gsap/ScrollTrigger") | null = null;

    async function initGSAP() {
      gsapModule = await import("gsap");
      ScrollTriggerModule = await import("gsap/ScrollTrigger");

      const gsap = gsapModule.gsap;
      const ScrollTrigger = ScrollTriggerModule.ScrollTrigger;
      gsap.registerPlugin(ScrollTrigger);

      // Nav scroll
      ScrollTrigger.create({
        start: "top -80",
        onEnter: () => setNavScrolled(true),
        onLeaveBack: () => setNavScrolled(false),
      });

      // Hero entrance
      const htl = gsap.timeline({ delay: 0.3 });
      htl
        .from(".hero-tag", { opacity: 0, y: 20, duration: 0.7 })
        .from(".hero h1", { opacity: 0, y: 40, duration: 1, ease: "power3.out" }, "-=0.3")
        .from(".hero-sub", { opacity: 0, y: 25, duration: 0.7 }, "-=0.4")
        .from(".hero-actions", { opacity: 0, y: 25, duration: 0.7 }, "-=0.3")
        .from(".hero-stats", { opacity: 0, y: 15, duration: 0.6 }, "-=0.2")
        .from(".scroll-hint", { opacity: 0, duration: 1 }, "-=0.1");

      // Reveals
      document.querySelectorAll(".rv").forEach((el) => {
        gsap.to(el, {
          opacity: 1,
          y: 0,
          duration: 0.85,
          ease: "power2.out",
          scrollTrigger: { trigger: el, start: "top 87%" },
        });
      });
      document.querySelectorAll(".rv-l").forEach((el) => {
        gsap.to(el, {
          opacity: 1,
          x: 0,
          duration: 0.85,
          ease: "power2.out",
          scrollTrigger: { trigger: el, start: "top 85%" },
        });
      });
      document.querySelectorAll(".rv-r").forEach((el) => {
        gsap.to(el, {
          opacity: 1,
          x: 0,
          duration: 0.85,
          ease: "power2.out",
          scrollTrigger: { trigger: el, start: "top 85%" },
        });
      });
      document.querySelectorAll(".rv-s").forEach((el) => {
        gsap.to(el, {
          opacity: 1,
          scale: 1,
          duration: 1,
          ease: "power2.out",
          scrollTrigger: { trigger: el, start: "top 85%" },
        });
      });

      // Feature, tier & price card staggers
      gsap.utils.toArray<HTMLElement>(".feat-card").forEach((c, i) => {
        gsap.to(c, {
          opacity: 1,
          y: 0,
          duration: 0.65,
          delay: i * 0.08,
          ease: "power2.out",
          scrollTrigger: { trigger: c, start: "top 90%" },
        });
      });
      gsap.utils.toArray<HTMLElement>(".flip-container").forEach((c, i) => {
        gsap.to(c, {
          opacity: 1,
          y: 0,
          duration: 0.6,
          delay: i * 0.1,
          ease: "power2.out",
          scrollTrigger: { trigger: c, start: "top 90%" },
        });
      });
      gsap.utils.toArray<HTMLElement>(".price-card").forEach((c, i) => {
        gsap.to(c, {
          opacity: 1,
          y: 0,
          duration: 0.65,
          delay: i * 0.09,
          ease: "power2.out",
          scrollTrigger: { trigger: c, start: "top 90%" },
        });
      });

      // Score counter animation
      ScrollTrigger.create({
        trigger: ".pr-mock",
        start: "top 75%",
        onEnter: () => {
          if (scoreAnimated.current) return;
          scoreAnimated.current = true;
          const el = scoreRef.current;
          const bar = barRef.current;
          if (!el || !bar) return;
          let cur = 0;
          const iv = setInterval(() => {
            cur++;
            el.textContent = String(cur);
            if (cur >= 23) {
              clearInterval(iv);
              el.textContent = "23/100";
            }
          }, 35);
          setTimeout(() => {
            bar.style.width = "23%";
          }, 150);
        },
        once: true,
      });
    }

    initGSAP();

    return () => {
      if (ScrollTriggerModule) {
        ScrollTriggerModule.ScrollTrigger.getAll().forEach((t) => t.kill());
      }
    };
  }, []);

  // FAQ toggle
  const toggleFaq = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const item = e.currentTarget.parentElement;
    if (!item) return;
    const isOpen = item.classList.contains("open");
    document.querySelectorAll(".faq-item").forEach((i) => i.classList.remove("open"));
    if (!isOpen) item.classList.add("open");
  }, []);

  return (
    <>
      <ShaderBackground />
      <GlitchOverlay />

      {/* ===== NAV ===== */}
      <nav
        className={`fixed top-0 left-0 right-0 z-[100] px-10 py-4 flex items-center justify-between border-b transition-all duration-500 ${
          navScrolled
            ? "bg-[rgba(5,6,8,0.92)] shadow-[0_4px_30px_rgba(0,0,0,0.3)]"
            : "bg-[rgba(5,6,8,0.6)]"
        } backdrop-blur-[24px] backdrop-saturate-[1.2] border-[var(--border)]`}
      >
        <a href="#" className="flex items-center gap-2.5 no-underline font-[var(--font-heading)] font-extrabold text-[1.35rem] text-[var(--text)] tracking-tight">
          <div className="w-[30px] h-[30px] bg-gradient-to-br from-[var(--accent)] to-[#009965] rounded-md grid place-items-center text-[15px] text-[var(--bg)] shadow-[0_0_20px_rgba(0,255,163,0.2)]">
            <IconShield />
          </div>
          SlopShield
        </a>
        <div className="nav-links-desktop flex gap-7 items-center">
          <NavLink href="#features">Features</NavLink>
          <NavLink href="#tiers">Tiers</NavLink>
          <NavLink href="#pricing">Pricing</NavLink>
          <NavLink href="#faq">FAQ</NavLink>
          <NavLink href="https://github.com/Okabe-Shota/SlopShield">GitHub</NavLink>
          <a
            href="https://github.com/apps/slopshield"
            className="bg-[var(--accent)] text-[var(--bg)] px-5 py-2 rounded-[7px] font-bold text-[0.95rem] tracking-tight transition-all duration-300 hover:shadow-[var(--glow)] hover:-translate-y-0.5 no-underline"
          >
            Install Free
          </a>
        </div>
      </nav>

      {/* ===== HERO ===== */}
      <section className="hero relative z-2 min-h-screen flex flex-col items-center justify-center text-center pt-40 pb-24 px-8">
        <div className="hero-content max-w-[820px] relative z-3">
          <div className="hero-tag inline-flex items-center gap-2.5 py-1.5 pl-2.5 pr-4 border border-[var(--accent-border)] rounded-full font-[family-name:var(--font-mono)] text-[0.85rem] text-[var(--accent)] bg-[var(--accent-dim)] mb-10 tracking-wide">
            <span className="pulse-dot" />
            Open Source &middot; GitHub App &middot; Self-hostable
          </div>
          <h1
            className="font-[family-name:var(--font-display)] font-normal leading-[1.15] tracking-tight mb-7 text-white"
            style={{ fontSize: "clamp(3rem, 6vw, 5rem)" }}
          >
            Stop reviewing PRs
            <br />
            that don&apos;t deserve
            <br />
            <span className="glitch-text" data-text="your time.">
              your time.
            </span>
          </h1>
          <p className="hero-sub text-[1.3rem] text-[var(--text-2)] leading-[1.75] max-w-[560px] mx-auto mb-11">
            SlopShield auto-scores every Pull Request in 2 seconds.
            <br />
            Low-quality PRs get drafted. You focus on code that matters.
          </p>
          <div className="hero-actions flex gap-4 justify-center flex-wrap mb-12">
            <a
              href="https://github.com/apps/slopshield"
              className="inline-flex items-center gap-2.5 bg-[var(--accent)] text-[var(--bg)] py-3.5 px-8 rounded-[10px] font-bold text-[1.1rem] no-underline transition-all duration-300 hover:-translate-y-[3px] hover:shadow-[var(--glow)]"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22" />
              </svg>
              Install Free
            </a>
            <a
              href="#demo"
              className="inline-flex items-center gap-2 bg-transparent text-[var(--text)] py-3.5 px-8 rounded-[10px] font-semibold text-[1.1rem] no-underline border border-white/10 transition-all duration-300 hover:border-white/20 hover:bg-white/[0.03]"
            >
              See it in action &darr;
            </a>
          </div>
          <div className="hero-stats flex gap-12 justify-center font-[family-name:var(--font-mono)] text-[0.9rem] text-[var(--text-3)]">
            <span className="flex items-center gap-1.5">
              <IconCheck className="text-[var(--accent)] inline w-4 h-4" /> Zero config
            </span>
            <span className="flex items-center gap-1.5">
              <IconCheck className="text-[var(--accent)] inline w-4 h-4" /> 2s analysis
            </span>
            <span className="flex items-center gap-1.5">
              <IconCheck className="text-[var(--accent)] inline w-4 h-4" /> CI unaffected
            </span>
          </div>
        </div>
        <div className="scroll-hint absolute bottom-8 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2.5">
          <span className="font-[family-name:var(--font-mono)] text-[0.7rem] text-[var(--text-3)] tracking-[0.2em] uppercase">
            scroll
          </span>
          <div className="line" />
        </div>
      </section>

      {/* ===== PAIN ===== */}
      <section className="relative z-2 py-32 px-8">
        <div className="pain-divider" />
        <div className="pain-inner rv max-w-[720px] mx-auto text-center">
          <p
            className="font-[family-name:var(--font-heading)] font-bold leading-[1.45] tracking-tight mb-7"
            style={{ fontSize: "clamp(1.8rem, 3.5vw, 2.6rem)" }}
          >
            &ldquo;How many PRs in your repo{" "}
            <em className="not-italic text-[var(--accent)]">actually deserve</em> your review
            time?&rdquo;
          </p>
          <p className="text-[1.15rem] text-[var(--text-2)] leading-[1.8] max-w-[560px] mx-auto mb-8">
            AI coding tools have 3x&apos;d PR volume. Half are boilerplate, hallucinated fixes, or
            zero-context dumps. Your attention is finite.
          </p>
          <div className="w-12 h-0.5 bg-[var(--accent)] mx-auto my-8 opacity-35" />
          <p className="font-[family-name:var(--font-mono)] text-[0.95rem] text-[var(--accent)] tracking-wide">
            SlopShield doesn&apos;t detect AI &mdash; it detects quality.
          </p>
        </div>
      </section>

      {/* ===== DEMO ===== */}
      <section className="relative z-2 py-24 px-8" id="demo">
        <div className="rv font-[family-name:var(--font-mono)] text-[0.85rem] text-[var(--accent)] tracking-[0.2em] uppercase text-center mb-3">
          Live Preview
        </div>
        <h2
          className="rv font-[family-name:var(--font-heading)] font-extrabold text-center tracking-tight mb-3 leading-[1.2]"
          style={{ fontSize: "clamp(2.2rem, 4vw, 3.2rem)" }}
        >
          This report arrives in 2 seconds.
        </h2>
        <p className="rv text-center text-[var(--text-2)] text-[1.15rem] mb-14">
          Every PR. Automatically. Zero configuration.
        </p>

        <div className="pr-mock rv-s max-w-[780px] mx-auto bg-[var(--bg-card)] border border-[var(--border)] rounded-[14px] overflow-hidden shadow-[0_30px_100px_rgba(0,0,0,0.5),0_0_0_1px_rgba(255,255,255,0.03)]">
          {/* PR Header */}
          <div className="flex items-center gap-3 px-5 py-3.5 border-b border-[var(--border)] bg-white/[0.015]">
            <div className="w-[30px] h-[30px] rounded-full bg-gradient-to-br from-[var(--accent)] to-[#007a55] grid place-items-center text-[13px] font-extrabold text-black">
              S
            </div>
            <div className="flex-1">
              <strong className="text-[1rem]">slopshield</strong>
              <span className="text-[0.85rem] text-[var(--text-3)] ml-2">bot &middot; just now</span>
            </div>
            <span className="font-[family-name:var(--font-mono)] text-[0.7rem] px-2.5 py-0.5 rounded-full bg-[var(--accent-dim)] text-[var(--accent)] border border-[var(--accent-border)]">
              app
            </span>
          </div>

          {/* PR Body */}
          <div className="p-6">
            <div className="font-[family-name:var(--font-heading)] text-[1.25rem] font-bold mb-5 flex items-center gap-2">
              <IconShield className="inline w-5 h-5 mr-1" /> SlopShield Quality Report
            </div>

            {/* Score Block */}
            <div className="flex items-center gap-5 p-4 bg-black/25 border border-[var(--border)] rounded-[10px] mb-5">
              <div
                ref={scoreRef}
                className="font-[family-name:var(--font-mono)] text-[2rem] font-extrabold text-[var(--red)] leading-none min-w-[85px]"
              >
                0
              </div>
              <div className="flex-1">
                <div className="font-[family-name:var(--font-mono)] text-[0.9rem] font-bold tracking-[0.06em] uppercase text-[var(--red)]">
                  HOLD
                </div>
                <div className="text-[0.85rem] text-[var(--text-3)] mt-0.5">
                  Complexity: simple (~10 min review)
                </div>
              </div>
              <div className="flex-1 h-[5px] bg-white/5 rounded-[3px] overflow-hidden">
                <div ref={barRef} className="score-fill" />
              </div>
            </div>

            {/* Signal Table */}
            <table className="w-full border-collapse mb-5 text-[0.95rem]">
              <thead>
                <tr>
                  <th className="text-left font-[family-name:var(--font-mono)] text-[0.78rem] text-[var(--text-3)] uppercase tracking-[0.1em] px-3 py-2 border-b border-[var(--border)]">
                    Signal
                  </th>
                  <th className="text-left font-[family-name:var(--font-mono)] text-[0.78rem] text-[var(--text-3)] uppercase tracking-[0.1em] px-3 py-2 border-b border-[var(--border)]">
                    Status
                  </th>
                  <th className="text-left font-[family-name:var(--font-mono)] text-[0.78rem] text-[var(--text-3)] uppercase tracking-[0.1em] px-3 py-2 border-b border-[var(--border)]">
                    Detail
                  </th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["Description", "OK", "206 chars", "text-[var(--accent)]"],
                  ["Linked Issue", "NG", "Not found", "text-[var(--red)]"],
                  ["Tests", "NG", "No test changes", "text-[var(--red)]"],
                  ["Commit Messages", "WARN", "Generic message", "text-[var(--yellow)]"],
                  ["Code Style", "OK", "Consistent", "text-[var(--accent)]"],
                ].map(([signal, status, detail, color]) => (
                  <tr key={signal}>
                    <td className="px-3 py-2 border-b border-white/[0.02] text-[var(--text-2)]">
                      {signal}
                    </td>
                    <td
                      className={`px-3 py-2 border-b border-white/[0.02] font-[family-name:var(--font-mono)] font-bold text-[0.9rem] ${color}`}
                    >
                      {status}
                    </td>
                    <td className="px-3 py-2 border-b border-white/[0.02] text-[var(--text-2)]">
                      {detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Security Findings */}
            <div className="flex items-center gap-3 px-3 py-2.5 bg-[var(--red-dim)] border border-[rgba(255,61,90,0.15)] rounded-[7px] mb-1.5 text-[0.92rem]">
              <span className="font-[family-name:var(--font-mono)] text-[0.7rem] font-bold tracking-[0.06em] uppercase px-2 py-0.5 rounded-[3px] min-w-[60px] text-center bg-[rgba(255,61,90,0.2)] text-[var(--red)]">
                CRITICAL
              </span>
              <span className="font-[family-name:var(--font-mono)] text-[0.85rem] text-[var(--text-2)]">
                src/config.js
              </span>
              <span className="text-[0.85rem] text-[var(--text-3)] flex-1 text-right">
                hardcoded-secret
              </span>
            </div>
            <div className="flex items-center gap-3 px-3 py-2.5 bg-[var(--red-dim)] border border-[rgba(255,61,90,0.15)] rounded-[7px] mb-1.5 text-[0.92rem]">
              <span className="font-[family-name:var(--font-mono)] text-[0.7rem] font-bold tracking-[0.06em] uppercase px-2 py-0.5 rounded-[3px] min-w-[60px] text-center bg-[rgba(255,138,61,0.2)] text-[var(--orange)]">
                HIGH
              </span>
              <span className="font-[family-name:var(--font-mono)] text-[0.85rem] text-[var(--text-2)]">
                src/utils.js
              </span>
              <span className="text-[0.85rem] text-[var(--text-3)] flex-1 text-right">
                eval-usage
              </span>
            </div>

            {/* Suggestions */}
            <div className="mt-4">
              {[
                <>Link a related issue using <code className="font-[family-name:var(--font-mono)] text-[0.85rem] text-[var(--accent)] bg-[var(--accent-dim)] px-1.5 py-0.5 rounded-[3px]">Fixes #123</code></>,
                "Add tests for changed code paths",
                "Remove hardcoded secrets — use env variables",
              ].map((text, i) => (
                <div key={i} className="flex items-center gap-2 py-1 text-[0.92rem] text-[var(--text-2)]">
                  <div className="w-[13px] h-[13px] border-[1.5px] border-[var(--text-3)] rounded-[3px] shrink-0" />
                  {text}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="rv text-center mt-8 font-[family-name:var(--font-mono)] text-[0.9rem] text-[var(--text-3)]">
          <IconZap className="inline w-4 h-4 text-[var(--accent)]" /> Generated in <strong className="text-[var(--accent)]">1.8s</strong> &mdash;
          independent of your CI
        </div>
      </section>

      {/* ===== FEATURES ===== */}
      <section className="relative z-2 py-32 px-8" id="features">
        <div className="rv font-[family-name:var(--font-mono)] text-[0.85rem] text-[var(--accent)] tracking-[0.2em] uppercase text-center mb-3">
          Capabilities
        </div>
        <h2
          className="rv font-[family-name:var(--font-heading)] font-extrabold text-center tracking-tight mb-3 leading-[1.2]"
          style={{ fontSize: "clamp(2.2rem, 4vw, 3.2rem)" }}
        >
          Six shields. One command: none.
        </h2>
        <p className="rv text-center text-[var(--text-2)] text-[1.15rem] mb-14">
          Every PR analyzed across 6 dimensions. Automatically.
        </p>
        <div className="feat-grid grid grid-cols-3 gap-4 max-w-[960px] mx-auto">
          {[
            { icon: <IconChart />, title: "Static Analysis", desc: "Description quality, issue links, test presence, commit messages, style consistency." },
            { icon: <IconLock />, title: "Security Scan", desc: "Hardcoded secrets, AWS keys, eval(), innerHTML, SQL concatenation. Auto false-positive filter." },
            { icon: <IconPackage />, title: "Dependency Risk", desc: "Typosquatting, low-download packages, install scripts, unpinned versions. npm verified." },
            { icon: <IconBreaking />, title: "Breaking Changes", desc: "Export removals, signature changes in .d.ts / index.ts / main.ts. Undocumented breakage alerts." },
            { icon: <IconClock />, title: "Complexity Rating", desc: "Trivial (5 min) to major (60+ min). Plan your review queue before reading a single line." },
            { icon: <IconBrain />, title: "Context Analysis", desc: "LLM-powered: codebase understanding, hallucination detection, phantom bug identification.", pro: true },
          ].map((f) => (
            <div
              key={f.title}
              className="feat-card rv bg-[var(--bg-card)] border border-[var(--border)] rounded-xl p-7 transition-all duration-400 relative overflow-hidden hover:-translate-y-[5px] hover:border-[var(--accent-border)] hover:bg-[var(--bg-card-hover)] hover:shadow-[0_20px_60px_rgba(0,255,163,0.04)]"
            >
              <div className="w-10 h-10 rounded-[9px] grid place-items-center text-[1.15rem] mb-4 bg-[var(--accent-dim)] border border-[var(--accent-border)]">
                {f.icon}
              </div>
              <h3 className="font-[family-name:var(--font-heading)] text-[1.2rem] font-bold mb-2 tracking-tight">
                {f.title}
              </h3>
              <p className="text-[1rem] text-[var(--text-2)] leading-[1.65]">{f.desc}</p>
              {f.pro && (
                <span className="inline-block mt-3 font-[family-name:var(--font-mono)] text-[0.72rem] px-2 py-0.5 rounded-[3px] bg-[rgba(61,138,255,0.1)] text-[var(--blue)] border border-[rgba(61,138,255,0.2)] tracking-wide">
                  PRO
                </span>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* ===== GATEKEEPER ===== */}
      <section className="relative z-2 py-24 px-8">
        <div className="gate-inner grid grid-cols-2 gap-16 max-w-[900px] mx-auto items-center">
          <div className="rv-l">
            <h2
              className="font-[family-name:var(--font-heading)] font-extrabold tracking-tight mb-4 leading-[1.25]"
              style={{ fontSize: "clamp(1.8rem, 3.2vw, 2.4rem)" }}
            >
              The <em className="not-italic text-[var(--accent)]">gatekeeper</em> works
              <br />
              while you sleep.
            </h2>
            <p className="text-[var(--text-2)] text-[1.05rem] leading-[1.7] mb-4">
              PRs below threshold are auto-converted to draft. You never see them. The contributor
              gets actionable feedback.
            </p>
            <p className="font-[family-name:var(--font-mono)] text-[0.95rem] text-[var(--accent)]">
              You do nothing. SlopShield does everything.
            </p>
          </div>
          <div className="rv-r bg-[var(--bg-card)] border border-[var(--border)] rounded-xl p-5">
            <div className="flex items-center gap-3 p-3 bg-[var(--red-dim)] border border-[rgba(255,61,90,0.12)] rounded-lg mb-3">
              <IconCircleFilled className="text-[var(--red)] w-4 h-4 shrink-0" />
              <div className="flex-1">
                <div className="font-semibold text-[0.95rem]">fix: update stuff lol</div>
                <div className="font-[family-name:var(--font-mono)] text-[0.8rem] text-[var(--red)]">
                  Score: 12/100
                </div>
              </div>
              <span className="font-[family-name:var(--font-mono)] text-[0.75rem] font-bold text-[var(--red)] bg-[rgba(255,61,90,0.12)] px-2 py-0.5 rounded tracking-wide">
                HOLD
              </span>
            </div>
            <div className="text-center py-1.5 text-[var(--text-3)] text-[1.1rem]">&darr;</div>
            <div className="py-3 px-4 bg-[var(--accent-dim)] border border-dashed border-[var(--accent-border)] rounded-lg text-center font-[family-name:var(--font-mono)] text-[0.9rem] text-[var(--accent)]">
              <IconCheck className="inline w-4 h-4 mr-1" /> Auto-converted to Draft &middot; Suggestions posted
            </div>
          </div>
        </div>
      </section>

      {/* ===== SCORE TIERS ===== */}
      <section className="relative z-2 py-32 px-8" id="tiers">
        <div className="rv font-[family-name:var(--font-mono)] text-[0.85rem] text-[var(--accent)] tracking-[0.2em] uppercase text-center mb-3">
          Score Tiers
        </div>
        <h2
          className="rv font-[family-name:var(--font-heading)] font-extrabold text-center tracking-tight mb-3 leading-[1.2]"
          style={{ fontSize: "clamp(2.2rem, 4vw, 3.2rem)" }}
        >
          Four tiers. Instant clarity.
        </h2>
        <p className="rv text-center text-[var(--text-2)] text-[1.15rem] mb-14">
          Hover to reveal what each tier means for your workflow.
        </p>
        <div className="tiers-grid grid grid-cols-4 gap-5 max-w-[1100px] mx-auto">
          {([
            {
              tier: "pass",
              range: "85 – 100",
              name: "Pass",
              desc: "High quality.\nMinimal review needed.",
              nameColor: "text-[var(--accent)]",
              details: [
                "Description is detailed and clear",
                "Tests included for changes",
                "Issue linked properly",
                "No security findings",
                "Consistent with repo style",
              ],
              action: "Auto-approve eligible",
              actionClass: "bg-[var(--accent-dim)] text-[var(--accent)]",
            },
            {
              tier: "review",
              range: "40 – 84",
              name: "Review",
              desc: "Decent quality.\nCheck the suggestions.",
              nameColor: "text-[var(--yellow)]",
              details: [
                "Minor issues detected",
                "Missing test or issue link",
                "Generic commit messages",
                "Low-severity warnings",
                "Actionable suggestions given",
              ],
              action: "Normal review queue",
              actionClass: "bg-[var(--yellow-dim)] text-[var(--yellow)]",
            },
            {
              tier: "flag",
              range: "20 – 39",
              name: "Flag",
              desc: "Quality concerns.\nReview carefully.",
              nameColor: "text-[var(--orange)]",
              details: [
                "Multiple signals failing",
                "Security issues found",
                "No description or tests",
                "Possible boilerplate code",
                "Breaking changes undocumented",
              ],
              action: "Prioritize careful review",
              actionClass: "bg-[var(--orange-dim)] text-[var(--orange)]",
            },
            {
              tier: "hold",
              range: "0 – 19",
              name: "Hold",
              desc: "Auto-drafted.\nNeeds major rework.",
              nameColor: "text-[var(--red)]",
              details: [
                "Critical security issues",
                "Empty or single-line description",
                "No tests, no issue, no context",
                "Possible hallucinated fix",
                "Auto-converted to draft",
              ],
              action: "Gatekeeper blocks it",
              actionClass: "bg-[var(--red-dim)] text-[var(--red)]",
            },
          ] as const).map((t) => (
            <div key={t.tier} className={`flip-container tier-${t.tier} rv h-[480px] cursor-pointer`}>
              <div className="flip-card">
                <div className="flip-front">
                  <div className="font-[family-name:var(--font-mono)] text-[0.95rem] text-[var(--text-3)] tracking-[0.06em] mb-3">
                    {t.range}
                  </div>
                  <div className={`font-[family-name:var(--font-display)] text-[2.3rem] mb-3 ${t.nameColor}`}>
                    {t.name}
                  </div>
                  <div className="text-[1.05rem] text-[var(--text-2)] text-center leading-[1.6] whitespace-pre-line">
                    {t.desc}
                  </div>
                  <div className="absolute bottom-5 font-[family-name:var(--font-mono)] text-[0.8rem] text-[var(--text-3)] tracking-[0.05em] opacity-60">
                    hover to flip &rarr;
                  </div>
                </div>
                <div className="flip-back">
                  <div className={`font-[family-name:var(--font-heading)] text-[1.25rem] font-bold mb-4 flex items-center gap-2 ${t.nameColor}`}>
                    <IconDiamond className="inline w-4 h-4" /> {t.name} Details
                  </div>
                  <ul className="list-none text-[0.95rem] text-[var(--text-2)] leading-[2] space-y-0.5">
                    {t.details.map((d) => (
                      <li key={d} className="flex items-start gap-2">
                        <span className="text-[var(--text-3)] shrink-0 text-[1.1rem]">&rsaquo;</span> {d}
                      </li>
                    ))}
                  </ul>
                  <div className={`mt-auto pt-4 font-[family-name:var(--font-mono)] text-[0.92rem] px-3 py-1.5 rounded-[6px] ${t.actionClass}`}>
                    &rarr; {t.action}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      ===== PRICING =====
      <section className="relative z-2 py-32 px-8" id="pricing">
        <div className="rv font-[family-name:var(--font-mono)] text-[0.85rem] text-[var(--accent)] tracking-[0.2em] uppercase text-center mb-3">
          {/* Pricing */}
        </div>
        <h2
          className="rv font-[family-name:var(--font-heading)] font-extrabold text-center tracking-tight mb-3 leading-[1.2]"
          style={{ fontSize: "clamp(2.2rem, 4vw, 3.2rem)" }}
        >
          {/* Choose your defense level. */}
        </h2>
        <p className="rv text-center text-[var(--text-2)] text-[1.15rem] mb-14">
          {/* From solo patrolling to citadel-grade protection. */}
        </p>
        {/* <div className="pricing-grid grid grid-cols-4 gap-4 max-w-[1060px] mx-auto">
          {([
            {
              name: "Patrol",
              tagline: "For individuals & small projects",
              price: "$0",
              mo: "",
              period: "Free forever",
              features: [
                [true, "Static analysis"],
                [true, "Security scan"],
                [true, "Dependency risk"],
                [true, "Breaking changes"],
                [true, "Complexity rating"],
                [true, "50 PRs / month"],
                [false, "Context analysis"],
                [false, "Trust scores"],
              ] as [boolean, string][],
              btn: "Install Free",
              btnClass: "bg-white/[0.04] text-[var(--text)] border border-[var(--border)] hover:bg-white/[0.07]",
              recommended: false,
              icon: "patrol",
            },
            {
              name: "Shield",
              tagline: "For growing teams",
              price: "$9",
              mo: "/mo",
              period: "Per repository",
              features: [
                [true, "Everything in Patrol"],
                [true, "LLM context analysis"],
                [true, "Trust scores"],
                [true, "Feedback learning"],
                [true, "Unlimited PRs"],
                [true, "Slack / Discord alerts"],
                [false, "Priority support"],
                [false, "Custom rules"],
              ] as [boolean, string][],
              btn: "Start Shield",
              btnClass: "bg-[var(--accent)] text-[var(--bg)] hover:shadow-[var(--glow)] hover:-translate-y-0.5",
              recommended: true,
              icon: "shield",
            },
            {
              name: "Fortress",
              tagline: "For teams at scale",
              price: "$29",
              mo: "/mo",
              period: "Per repository",
              features: [
                [true, "Everything in Shield"],
                [true, "Priority support"],
                [true, "Custom scoring rules"],
                [true, "Team analytics dashboard"],
                [true, "Org-wide policies"],
                [true, "SSO / SAML"],
                [true, "Audit log"],
                [false, "Dedicated infra"],
              ] as [boolean, string][],
              btn: "Start Fortress",
              btnClass: "bg-white/[0.04] text-[var(--text)] border border-[var(--border)] hover:bg-white/[0.07]",
              recommended: false,
              icon: "fortress",
            },
            {
              name: "Citadel",
              tagline: "Enterprise-grade protection",
              price: "Custom",
              mo: "",
              period: "Annual contract",
              features: [
                [true, "Everything in Fortress"],
                [true, "Dedicated infrastructure"],
                [true, "On-prem / VPC deploy"],
                [true, "Custom LLM integration"],
                [true, "SLA guarantee"],
                [true, "Dedicated CSM"],
                [true, "Compliance (SOC2)"],
                [true, "Unlimited repos"],
              ] as [boolean, string][],
              btn: "Contact Sales",
              btnClass: "bg-transparent text-[var(--text)] border border-[var(--accent-border)] hover:border-[var(--accent)] hover:bg-[var(--accent-dim)]",
              recommended: false,
              icon: "citadel",
            },
          ]).map((plan) => (
            <div
              key={plan.name}
              className={`price-card rv bg-[var(--bg-card)] border rounded-[14px] p-8 flex flex-col relative transition-all duration-400 hover:-translate-y-1 hover:shadow-[0_15px_50px_rgba(0,0,0,0.3)] ${
                plan.recommended
                  ? "border-[var(--accent-border)] shadow-[var(--glow)]"
                  : "border-[var(--border)]"
              }`}
            >
              {plan.recommended && (
                <span className="absolute -top-[9px] left-1/2 -translate-x-1/2 font-[family-name:var(--font-mono)] text-[0.7rem] font-bold tracking-[0.1em] px-3 py-0.5 bg-[var(--accent)] text-[var(--bg)] rounded">
                  POPULAR
                </span>
              )}
              <PricingIcon type={plan.icon} />
              <div className="font-[family-name:var(--font-heading)] text-[1.25rem] font-extrabold mb-1 tracking-tight">
                {plan.name}
              </div>
              <div className="text-[0.9rem] text-[var(--text-2)] mb-4">{plan.tagline}</div>
              <div className="font-[family-name:var(--font-heading)] text-[2.2rem] font-extrabold tracking-tight mb-1">
                {plan.price}
                {plan.mo && <span className="text-[0.95rem] font-normal text-[var(--text-2)]">{plan.mo}</span>}
              </div>
              <div className="text-[0.9rem] text-[var(--text-2)] mb-5">{plan.period}</div>
              <ul className="list-none flex-1 mb-6">
                {plan.features.map(([included, text]) => (
                  <li key={text} className="py-1 text-[0.92rem] text-[var(--text-2)] flex items-center gap-2">
                    <span className={included ? "text-[var(--accent)] font-bold" : "text-[var(--red)] opacity-70"}>
                      {included ? "✓" : "✕"}
                    </span>
                    {text}
                  </li>
                ))}
              </ul>
              <button
                className={`block w-full text-center py-3 rounded-lg font-bold text-[1rem] transition-all duration-300 cursor-pointer ${plan.btnClass}`}
              >
                {plan.btn}
              </button>
            </div>
          ))}
        </div>*/}
      </section>

      {/* ===== FAQ ===== */}
      <section className="relative z-2 py-32 px-8" id="faq">
        <div className="rv font-[family-name:var(--font-mono)] text-[0.85rem] text-[var(--accent)] tracking-[0.2em] uppercase text-center mb-3">
          FAQ
        </div>
        <h2
          className="rv font-[family-name:var(--font-heading)] font-extrabold text-center tracking-tight mb-3 leading-[1.2]"
          style={{ fontSize: "clamp(2.2rem, 4vw, 3.2rem)" }}
        >
          Common questions
        </h2>
        <div className="h-8" />
        <div className="max-w-[680px] mx-auto">
          {[
            {
              q: "Does SlopShield block AI-generated PRs?",
              a: "No. SlopShield evaluates quality, not authorship. AI-generated PRs that are well-structured and tested will score high. Sloppy human PRs will score low.",
            },
            {
              q: "Will this slow down my CI?",
              a: "Not at all. SlopShield runs as a webhook, independent of CI. Analysis finishes in 2-5 seconds regardless of your pipeline.",
            },
            {
              q: "Can I override a score?",
              a: "Yes. Use /slopshield wrong [reason] to report incorrect assessments. Feedback is used to improve accuracy for your repo.",
            },
            {
              q: "What data do you store?",
              a: "Only analysis results (scores, signals, suggestions). Source code is never stored. The project is fully open-source.",
            },
            {
              q: "Can I self-host?",
              a: "Absolutely. Cloudflare Workers + Turso, both with free tiers. Clone, deploy, done. Full control, zero vendor lock-in.",
            },
          ].map((item) => (
            <div key={item.q} className="faq-item rv border-b border-[var(--border)] py-5">
              <div
                className="font-[family-name:var(--font-heading)] text-[1.1rem] font-semibold cursor-pointer flex items-center justify-between gap-4 transition-colors duration-300 hover:text-[var(--accent)] tracking-tight"
                onClick={toggleFaq}
              >
                {item.q}
                <span className="faq-tog font-[family-name:var(--font-mono)] text-[1.2rem] text-[var(--text-2)] transition-all duration-300 shrink-0 w-7 h-7 grid place-items-center rounded-md border border-[var(--border)] bg-white/[0.03]">
                  +
                </span>
              </div>
              <div className="faq-answer text-[1rem] text-[var(--text-2)] leading-[1.75]">
                {item.a}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ===== FINAL CTA ===== */}
      <section className="relative z-2 py-40 px-8 text-center">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[350px] bg-[radial-gradient(ellipse,rgba(0,255,163,0.06)_0%,transparent_70%)] pointer-events-none" />
        <div className="rv-s max-w-[1140px] mx-auto">
          <h2
            className="font-[family-name:var(--font-heading)] font-extrabold tracking-tight mb-4 relative z-2"
            style={{ fontSize: "clamp(2.2rem, 4.2vw, 3.2rem)" }}
          >
            Your review queue deserves better.
          </h2>
          <p className="text-[var(--text)] text-[1.2rem] mb-10 relative z-2">
            Start with Patrol. Upgrade when you need surgical precision.
          </p>
          <a
            href="https://github.com/apps/slopshield"
            className="inline-flex items-center gap-2.5 bg-[var(--accent)] text-[var(--bg)] py-4 px-10 rounded-[10px] font-bold text-[1.2rem] no-underline transition-all duration-300 hover:-translate-y-[3px] hover:shadow-[var(--glow)] relative z-2"
          >
            Install SlopShield &mdash; Free
          </a>
        </div>
      </section>

      {/* ===== FOOTER ===== */}
      <footer className="relative z-2 py-12 px-8 border-t border-[var(--border)] text-center">
        <div className="flex justify-center gap-8 mb-5">
          {[
            { label: "GitHub", href: "https://github.com/Okabe-Shota/SlopShield" },
            { label: "Documentation", href: "https://github.com/Okabe-Shota/SlopShield/blob/main/README.md" },
            { label: "Self-hosting", href: "https://github.com/Okabe-Shota/SlopShield/blob/main/docs/SELF-HOST.md" },
            { label: "Install", href: "https://github.com/apps/slopshield" },
          ].map((link) => (
            <a
              key={link.label}
              href={link.href}
              className="text-[var(--text-3)] no-underline text-[0.95rem] transition-colors duration-300 hover:text-[var(--text-2)]"
            >
              {link.label}
            </a>
          ))}
        </div>
        <div className="font-[family-name:var(--font-mono)] text-[0.85rem] text-[var(--text-3)]">
          &copy; 2026 SlopShield &middot; Open Source &middot; MIT License
        </div>
      </footer>
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Helper Components                                                 */
/* ------------------------------------------------------------------ */
function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      className="text-[var(--text-2)] no-underline text-[1rem] font-medium transition-colors duration-300 hover:text-[var(--text)] relative after:content-[''] after:absolute after:-bottom-1 after:left-0 after:right-0 after:h-px after:bg-[var(--accent)] after:scale-x-0 after:transition-transform after:duration-300 hover:after:scale-x-100"
    >
      {children}
    </a>
  );
}

function PricingIcon({ type }: { type: string }) {
  const cls = "w-11 h-11 mb-4";
  switch (type) {
    case "patrol":
      return (
        <svg className={cls} viewBox="0 0 44 44" fill="none">
          <circle cx="22" cy="22" r="20" stroke="#7082a0" strokeWidth="1.2" strokeDasharray="3 3" />
          <path d="M10 22s4.5-8 12-8 12 8 12 8-4.5 8-12 8-12-8-12-8z" stroke="#00ffa3" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="22" cy="22" r="3.5" stroke="#00ffa3" strokeWidth="1.8" />
          <circle cx="22" cy="22" r="1.2" fill="#00ffa3" />
        </svg>
      );
    case "shield":
      return (
        <svg className={cls} viewBox="0 0 44 44" fill="none">
          <path d="M22 4L6 11v10c0 9.5 6.8 18.4 16 20.5 9.2-2.1 16-11 16-20.5V11L22 4z" stroke="#00ffa3" strokeWidth="1.8" strokeLinejoin="round" fill="rgba(0,255,163,0.06)" />
          <path d="M15 22l4 4 9-9" stroke="#00ffa3" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "fortress":
      return (
        <svg className={cls} viewBox="0 0 44 44" fill="none">
          <rect x="8" y="18" width="28" height="20" rx="1" stroke="#00ffa3" strokeWidth="1.8" fill="rgba(0,255,163,0.04)" />
          <rect x="12" y="6" width="4" height="12" rx="0.5" stroke="#00ffa3" strokeWidth="1.5" />
          <rect x="20" y="6" width="4" height="12" rx="0.5" stroke="#00ffa3" strokeWidth="1.5" />
          <rect x="28" y="6" width="4" height="12" rx="0.5" stroke="#00ffa3" strokeWidth="1.5" />
          <rect x="12" y="4" width="4" height="3" rx="0.5" fill="#00ffa3" opacity="0.5" />
          <rect x="20" y="4" width="4" height="3" rx="0.5" fill="#00ffa3" opacity="0.5" />
          <rect x="28" y="4" width="4" height="3" rx="0.5" fill="#00ffa3" opacity="0.5" />
          <rect x="18" y="28" width="8" height="10" rx="1" stroke="#00ffa3" strokeWidth="1.5" />
        </svg>
      );
    case "citadel":
      return (
        <svg className={cls} viewBox="0 0 44 44" fill="none">
          <path d="M10 36L22 8l12 28" stroke="#00ffa3" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M6 36L22 8l16 28" stroke="#00ffa3" strokeWidth="1" strokeDasharray="2 2" opacity="0.4" />
          <circle cx="22" cy="8" r="2.5" fill="#00ffa3" opacity="0.7" />
          <line x1="10" y1="36" x2="34" y2="36" stroke="#00ffa3" strokeWidth="2" strokeLinecap="round" />
          <line x1="14" y1="28" x2="30" y2="28" stroke="#00ffa3" strokeWidth="1.2" strokeLinecap="round" opacity="0.5" />
          <line x1="16.5" y1="22" x2="27.5" y2="22" stroke="#00ffa3" strokeWidth="1" strokeLinecap="round" opacity="0.3" />
          <circle cx="12" cy="36" r="1.5" fill="#00ffa3" opacity="0.5" />
          <circle cx="22" cy="36" r="1.5" fill="#00ffa3" opacity="0.5" />
          <circle cx="32" cy="36" r="1.5" fill="#00ffa3" opacity="0.5" />
        </svg>
      );
    default:
      return null;
  }
}
