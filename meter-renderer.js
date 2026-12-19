(function () {
  'use strict';
  if ((location.protocol !== 'https:' && location.protocol !== 'http:') || location.hostname !== '127.0.0.1') return;
  globalThis.__AGContextMeter?.dispose();
  const {
    summarize,
    getLvlForRange,
    getDailyReferenceCost,
    calculateIntervalCost,
    normalizeModelFamily,
    resolveModelDisplayLabel,
    getModelRates,
    calculateTurnCost,
    calculateSessionCost,
    normalizeQuotaSummary,
    resolveApiKeySlotId,
    isGeminiApiKeyModel,
    sanitizeAccountEmail,
    sanitizeAccountDomain,
    buildTeamSlotId,
    isTeamSlotId,
    resolveManagedTeamProfile,
    migrateLegacyTeamDomainSlot,
    normalizeAccountQuotaStore,
    upsertAccountQuotaSnapshot,
    removeAccountQuotaEntry,
    evaluateStoredAccountQuota,
    normalizeApiKeyLedgerStore,
    anchorApiKeyLedgerSlot,
    configureTeamLedgerSlot,
    recordTeamExhaustionInStore,
    reconcileApiKeyLedgerStore,
    computeGeminiActualCostSinceDate,
    computeStandardCostSinceDate,
    evaluateApiKeyBalance,
    evaluateTeamQuotaPool,
    applyPostCompactionContext,
    parseProtoTimestampIso,
    formatResetTimeZh
  } = (globalThis.__AGContextMeterCore || {});
  const host = document.createElement('div');
  host.id = 'ag-context-meter';
  host.setAttribute('data-layout', 'wide');
  host.setAttribute('data-dock', 'fixed');
  host.setAttribute('data-window-active', 'true');
  const shadow = host.attachShadow({ mode: 'open' });

  // Antigravity 本地真实 Token 统计基准数据（纯净初始状态，启动时由宿主实时扫描本地实际账本注入）
  const ANTIGRAVITY_TOKEN_DATA = {
    updatedAt: "",
    firstUseDate: null,
    firstTokenDate: null,
    firstInstallDate: null,
    summary: {
      grandTotalTokens: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCacheTokens: 0,
      netTokens: 0,
      cacheRatio: 0,
      todayTokens: 0,
      todayInputTokens: 0,
      todayOutputTokens: 0,
      todayCacheTokens: 0,
      todayNetTokens: 0,
      todayCacheRatio: 0,
      todaySteps: 0,
      monthTokens: 0,
      yearTokens: 0,
      totalSteps: 0,
      totalConversations: 0,
      firstUseDate: null,
      firstTokenDate: null,
      activeDaysCount: 0
    },
    dailyMap: {}
  };

  const METER_VERSION = '3.6.0';
  const RING_RADIUS = 6.5;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  const QUOTA_RING_RADIUS = RING_RADIUS;
  const QUOTA_RING_CIRCUMFERENCE = RING_CIRCUMFERENCE;

  shadow.innerHTML = `<style>
    /* =====================================================================
       v3.0 Direction B × Antigravity 2.31 Onyx：设计令牌
       - 显式深色 / 浅色块：Onyx 匹配的兜底值（手动「深色 / 浅色」时使用，绝不白底白字）
       - :host([data-theme-mode="auto"])：直接桥接宿主 --onyx-* / --glass-* / --foreground 等令牌
       ===================================================================== */
    :host{
      position:fixed;top:6px;right:138px;z-index:2147483000;
      --ag-font-sans:var(--font-sans,"Google Sans Flex","Google Sans",-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif);
      --ag-font-mono:var(--editor-font-family,"Google Sans Code",ui-monospace,"Cascadia Mono",Consolas,monospace);
      --ag-w-regular:var(--font-weight-normal,400);
      --ag-w-medium:var(--font-weight-medium,500);
      --ag-w-semibold:var(--font-weight-semibold,600);
      --ag-w-bold:var(--font-weight-bold,700);
      --ag-fs-meta:10.5px;
      --ag-fs-body:11.5px;
      --ag-fs-title:13px;
      --ag-fs-hero:18px;
      --ag-fs-ui:12px;
      --ag-radius-lg:12px;
      --ag-radius-md:8px;
      --ag-radius-sm:4px;
      --ag-radius-full:9999px;
      font-family:var(--ag-font-sans);font-size:var(--ag-fs-ui);line-height:1.45;font-weight:var(--ag-w-regular);
      -webkit-app-region:no-drag;user-select:none;display:inline-flex;align-items:center;gap:2px;
      height:calc(var(--spacing,4px) * 7);min-height:28px;flex-shrink:0;vertical-align:middle;

      /* Onyx Dark 兜底 */
      --ag-fb-text-primary:#ececef;
      --ag-fb-text-secondary:#c4c4cc;
      --ag-fb-text-muted:#8e8e98;
      --ag-fb-toolbar-fg:#a1a1aa;
      --ag-fb-toolbar-fg-hover:#ececef;
      --ag-fb-toolbar-bg-hover:rgba(255,255,255,0.08);
      --ag-fb-toolbar-bg-active:rgba(255,255,255,0.12);
      --ag-fb-focus:rgba(147,180,230,0.55);
      --ag-fb-surface:#15151a;
      --ag-fb-well:#111115;
      --ag-fb-key:#24252a;
      --ag-fb-border:rgba(255,255,255,0.10);
      --ag-fb-hairline:rgba(255,255,255,0.08);
      --ag-fb-shadow:0 16px 40px -8px rgba(0,0,0,0.55),0 2px 8px rgba(0,0,0,0.30);
      --ag-fb-ok:#7cc47f;
      --ag-fb-warn:#e3a33b;
      --ag-fb-danger:#f26b6b;
      --ag-hairline-strong:rgba(255,255,255,0.18);
      --ag-track-bg:rgba(255,255,255,0.11);
      --ag-ring-track-default:rgba(255,255,255,0.22);
      --ag-ring-used-default:#e6e6eb;
      --ag-accent-default:#d97757;
      --ag-key-shadow:inset 0 1px 0 rgba(255,255,255,0.08),0 0 0 0.5px rgba(0,0,0,0.65),0 1px 2px rgba(0,0,0,0.28),0 3px 8px -2px rgba(0,0,0,0.22);
      --ag-well-shadow:inset 0 1px 2px rgba(0,0,0,0.25);
      --ag-well-border:rgba(255,255,255,0.06);
      --ag-scrollbar-thumb:rgba(255,255,255,0.16);
      --ag-scrollbar-hover:rgba(255,255,255,0.28);
      --ag-heat-lvl-0:#262523;
      --ag-heat-lvl-1:#543225;
      --ag-heat-lvl-2:#8a4832;
      --ag-heat-lvl-3:#b85c3e;
      --ag-heat-lvl-4:#d97757;
      --ag-heat-outline:#ffffff;
      --ag-heat-ink:rgba(255,255,255,0.9);
      --ag-heat-ink-shadow:0 1px 2px rgba(0,0,0,0.55);

      /* 令牌解析层（各组件只引用这一层） */
      --ag-text-primary:var(--ag-fb-text-primary);
      --ag-text-secondary:var(--ag-fb-text-secondary);
      --ag-text-muted:var(--ag-fb-text-muted);
      --ag-toolbar-fg:var(--ag-fb-toolbar-fg);
      --ag-toolbar-fg-hover:var(--ag-fb-toolbar-fg-hover);
      --ag-toolbar-bg-hover:var(--ag-fb-toolbar-bg-hover);
      --ag-toolbar-bg-active:var(--ag-fb-toolbar-bg-active);
      --ag-focus:var(--ag-fb-focus);
      --ag-surface:var(--ag-custom-panel-bg,var(--ag-fb-surface));
      --ag-well:var(--ag-fb-well);
      --ag-key:var(--ag-fb-key);
      --ag-border:var(--ag-fb-border);
      --ag-hairline:var(--ag-fb-hairline);
      --ag-shadow:var(--ag-fb-shadow);
      --ag-ok:var(--ag-fb-ok);
      --ag-warn:var(--ag-fb-warn);
      --ag-danger:var(--ag-fb-danger);
      --ag-accent:var(--ag-custom-token-accent,var(--ag-accent-default));
      --ag-ring-warn:var(--ag-warn);
      --ag-ring-danger:var(--ag-danger);

      color-scheme:dark;
      color:var(--ag-text-primary);
    }

    /* Onyx Light 兜底（手动「浅色」或自定义浅色面板背景） */
    :host([data-theme="light"]),
    :host([data-panel-tone="light"]){
      --ag-fb-text-primary:#18181b;
      --ag-fb-text-secondary:#3f3f46;
      --ag-fb-text-muted:#71717a;
      --ag-fb-toolbar-fg:#52525b;
      --ag-fb-toolbar-fg-hover:#18181b;
      --ag-fb-toolbar-bg-hover:rgba(10,10,12,0.07);
      --ag-fb-toolbar-bg-active:rgba(10,10,12,0.11);
      --ag-fb-focus:rgba(37,96,163,0.55);
      --ag-fb-surface:#ffffff;
      --ag-fb-well:rgba(10,10,12,0.055);
      --ag-fb-key:#ffffff;
      --ag-fb-border:rgba(10,10,12,0.11);
      --ag-fb-hairline:rgba(10,10,12,0.08);
      --ag-fb-shadow:0 14px 34px -10px rgba(10,10,12,0.14),0 2px 6px -1px rgba(10,10,12,0.06);
      --ag-fb-ok:#3f7f2e;
      --ag-fb-warn:#a16207;
      --ag-fb-danger:#d93636;
      --ag-hairline-strong:rgba(10,10,12,0.18);
      --ag-track-bg:rgba(10,10,12,0.08);
      --ag-ring-track-default:rgba(10,10,12,0.16);
      --ag-ring-used-default:#18181b;
      --ag-accent-default:#c6613f;
      --ag-key-shadow:inset 0 1px 0 #ffffff,0 0 0 0.5px rgba(10,10,12,0.067),0 1px 2px rgba(10,10,12,0.05),0 3px 6px -2px rgba(10,10,12,0.04);
      --ag-well-shadow:inset 0 1px 2px rgba(10,10,12,0.02);
      --ag-well-border:rgba(10,10,12,0.06);
      --ag-scrollbar-thumb:rgba(10,10,12,0.16);
      --ag-scrollbar-hover:rgba(10,10,12,0.28);
      --ag-heat-outline:#18181b;
      --ag-heat-ink:#18181b;
      --ag-heat-ink-shadow:none;
      color-scheme:light;
    }
    /* 自定义深色面板背景时恢复深色文字令牌 */
    :host([data-panel-tone="dark"]){
      --ag-fb-text-primary:#ececef;
      --ag-fb-text-secondary:#c4c4cc;
      --ag-fb-text-muted:#8e8e98;
      --ag-fb-border:rgba(255,255,255,0.10);
      --ag-fb-hairline:rgba(255,255,255,0.08);
      --ag-fb-well:rgba(255,255,255,0.05);
      --ag-fb-key:rgba(255,255,255,0.10);
      --ag-heat-ink:rgba(255,255,255,0.9);
      color-scheme:dark;
    }

    /* 跟随宿主（自动）：直接继承 Antigravity 2.31 Onyx 令牌 */
    :host([data-theme-mode="auto"]:not([data-panel-tone])){
      --ag-text-primary:var(--foreground,var(--ag-fb-text-primary));
      --ag-text-secondary:var(--secondary-foreground,var(--ag-fb-text-secondary));
      --ag-text-muted:var(--muted-foreground,var(--ag-fb-text-muted));
      --ag-toolbar-fg:var(--muted-foreground,var(--ag-fb-toolbar-fg));
      --ag-toolbar-fg-hover:var(--secondary-foreground,var(--ag-fb-toolbar-fg-hover));
      --ag-toolbar-bg-hover:var(--secondary,var(--ag-fb-toolbar-bg-hover));
      --ag-toolbar-bg-active:var(--sidebar-secondary,var(--ag-fb-toolbar-bg-active));
      --ag-focus:var(--nux-focus-ring,var(--ag-fb-focus));
      --ag-surface:var(--onyx-raised,var(--ag-fb-surface));
      --ag-well:var(--onyx-well,var(--ag-fb-well));
      --ag-key:var(--onyx-key,var(--ag-fb-key));
      --ag-border:var(--glass-border,var(--ag-fb-border));
      --ag-hairline:var(--border,var(--ag-fb-hairline));
      --ag-shadow:var(--glass-shadow,0 0 #0000),var(--ag-fb-shadow);
      --ag-ok:var(--success,var(--ag-fb-ok));
      --ag-warn:var(--warning,var(--ag-fb-warn));
      --ag-danger:var(--error,var(--ag-fb-danger));
    }

    /* 融入宿主原生布局容器时参与正常 Flexbox 空间分配（z-index:100 高于原生 Overview 浮层 z-30） */
    :host([data-dock="flow"]){
      position:relative !important;top:auto !important;right:auto !important;left:auto !important;bottom:auto !important;z-index:100;
      margin-right:4px !important;
    }
    :host([data-dock="flow"][data-elevated="true"]){
      z-index:2147483000 !important;
    }
    :host([data-window-active="false"]) .ag-unit{opacity:0.72}
    :host([data-window-active="false"]) .ag-unit:hover,
    :host([data-window-active="false"]) .ag-unit:focus-visible{opacity:1}

    *{box-sizing:border-box}
    .sr-only{
      position:absolute!important;width:1px!important;height:1px!important;
      padding:0!important;margin:-1px!important;overflow:hidden!important;
      clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important;
    }
    [hidden]{display:none!important}
    ::-webkit-scrollbar{width:5px;height:5px}
    ::-webkit-scrollbar-track{background:transparent}
    ::-webkit-scrollbar-thumb{background:var(--ag-scrollbar-thumb);border-radius:3px}
    ::-webkit-scrollbar-thumb:hover{background:var(--ag-scrollbar-hover)}
    button{font:inherit;color:inherit;cursor:pointer;background:none;border:0;padding:0}
    button:focus-visible,[tabindex]:focus-visible{outline:2px solid var(--ag-focus);outline-offset:2px}
    .num{font-variant-numeric:tabular-nums}

    /* ===== 顶栏胶囊：与原生 Onyx 顶栏按钮同高（h-7 = 28px）且全胶囊图标/数字光学中线严格对齐 ===== */
    .ag-unit{
      display:inline-flex;align-items:center;justify-content:center;
      height:calc(var(--spacing,4px) * 7);min-height:28px;padding:0 8px;border-radius:var(--ag-radius-full);border:0;
      background:transparent;color:var(--ag-toolbar-fg);
      white-space:nowrap;font-variant-numeric:tabular-nums;
      font-size:var(--ag-fs-ui);line-height:1;font-weight:var(--ag-w-medium);letter-spacing:-0.005em;gap:5px;
      transition:background-color .14s ease,color .14s ease,opacity .14s ease;
      flex-shrink:0;
    }
    .ag-unit:hover,.ag-unit:focus-visible,.ag-unit[aria-expanded="true"]{
      background:var(--ag-toolbar-bg-hover);color:var(--ag-toolbar-fg-hover);
    }
    .ag-unit:active{background:var(--ag-toolbar-bg-active)}

    #context-amount,#speed-amount,#quota-amount,#token-amount{
      display:inline-flex;align-items:center;line-height:1;padding-top:0.5px;
      font-variant-numeric:tabular-nums;color:inherit;
    }

    #badge.ag-unit-ring{padding:0 8px 0 7px;color:var(--ag-custom-context-text,var(--ag-toolbar-fg))}
    #badge.ag-unit-ring:hover,#badge.ag-unit-ring:focus-visible,#badge.ag-unit-ring[aria-expanded="true"]{
      color:var(--ag-custom-context-text,var(--ag-toolbar-fg-hover));
    }
    :host([data-occupancy="warn"]) #context-amount{color:var(--ag-ring-warn)}
    :host([data-occupancy="danger"]) #context-amount{color:var(--ag-ring-danger)}
    .ring-svg{width:14px;height:14px;display:block;flex-shrink:0;overflow:visible}
    .ring-track{stroke:var(--ag-custom-ring-track,var(--ag-ring-track-default))}
    .ring-fill{
      stroke:var(--ag-custom-ring-used,var(--ag-ring-used-default));
      transition:stroke-dasharray .22s ease,opacity .15s ease;
    }
    :host([data-occupancy="warn"]) .ring-fill{stroke:var(--ag-ring-warn)}
    :host([data-occupancy="danger"]) .ring-fill{stroke:var(--ag-ring-danger)}

    #badge-speed{color:var(--ag-custom-speed,var(--ag-toolbar-fg))}
    #badge-speed:hover,#badge-speed:focus-visible,#badge-speed[aria-expanded="true"]{color:var(--ag-custom-speed,var(--ag-toolbar-fg-hover))}
    .speed-icon{width:14px;height:14px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;opacity:0.88}

    #badge-quota{color:var(--ag-toolbar-fg)}
    #badge-quota[data-ring="on"]{padding:0 8px 0 7px}
    #badge-quota:hover,#badge-quota:focus-visible,#badge-quota[aria-expanded="true"]{color:var(--ag-toolbar-fg-hover)}
    #badge-quota[data-tone="warn"]{color:var(--ag-warn)}
    #badge-quota[data-tone="danger"]{color:var(--ag-danger)}
    #badge-quota[data-tone="muted"]{opacity:0.8}
    #badge-quota[data-tone="muted"]:hover,#badge-quota[data-tone="muted"]:focus-visible{opacity:1}
    .quota-ring-wrap{width:14px;height:14px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
    #badge-quota[data-ring="off"] .quota-ring-wrap{display:none!important}
    #badge-quota[data-ring="on"] .quota-key-icon{display:none!important}
    .quota-ring-svg{width:14px;height:14px;display:block;flex-shrink:0;overflow:visible}
    .quota-ring-track{stroke:var(--ag-ring-track-default)}
    .quota-ring-fill{stroke:var(--ag-ring-used-default);transition:stroke-dasharray .22s ease,stroke .15s ease}
    #badge-quota[data-tone="warn"] .quota-ring-fill{stroke:var(--ag-warn)}
    #badge-quota[data-tone="danger"] .quota-ring-fill{stroke:var(--ag-danger)}
    .quota-key-icon{width:14px;height:14px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;opacity:0.88}
    .quota-pending-dot{width:5px;height:5px;border-radius:50%;background:var(--ag-warn);flex-shrink:0;margin-left:1px}
    .quota-pending-dot[hidden]{display:none!important}

    #badge-tokens{color:var(--ag-custom-token-total,var(--ag-toolbar-fg))}
    #badge-tokens:hover,#badge-tokens:focus-visible,#badge-tokens[aria-expanded="true"]{color:var(--ag-custom-token-total,var(--ag-toolbar-fg-hover))}
    .token-fire-dot{width:6px;height:6px;border-radius:50%;background:var(--ag-accent);flex-shrink:0;opacity:0.92}

    #badge-overflow{width:28px;height:28px;padding:0;display:none}
    .overflow-icon{width:14px;height:14px;display:block}

    /* 渐进式宽度收缩四阶段: wide -> compact -> minimal -> ring-only */
    :host([data-layout="compact"]){gap:1px}
    :host([data-layout="compact"]) #badge.ag-unit-ring,
    :host([data-layout="compact"]) #badge-speed,
    :host([data-layout="compact"]) #badge-quota,
    :host([data-layout="compact"]) #badge-tokens{padding:0 6px;font-size:11.5px;gap:4px}
    :host([data-layout="minimal"]) #badge.ag-unit-ring{padding:0 7px 0 5px;font-size:11.5px;gap:4px}
    :host([data-layout="minimal"]) #badge-speed,
    :host([data-layout="minimal"]) #badge-quota,
    :host([data-layout="minimal"]) #badge-tokens{display:none!important}
    :host([data-layout="minimal"]) #badge-overflow{display:inline-flex!important}
    :host([data-layout="ring-only"]) #badge.ag-unit-ring{width:28px;padding:0;gap:0}
    :host([data-layout="ring-only"]) #badge .ring-svg{width:16px;height:16px}
    :host([data-layout="ring-only"]) #context-amount,
    :host([data-layout="ring-only"]) #badge-speed,
    :host([data-layout="ring-only"]) #badge-quota,
    :host([data-layout="ring-only"]) #badge-tokens,
    :host([data-layout="ring-only"]) #badge-overflow{display:none!important}

    /* ===== 统一悬停气泡（三个胶囊共用，三层结构） ===== */
    #context-tooltip{
      position:fixed;top:0;left:0;z-index:2147483600;
      min-width:168px;max-width:280px;padding:9px 12px 10px;
      border-radius:var(--ag-radius-lg);border:1px solid var(--ag-border);
      background:var(--ag-surface);color:var(--ag-text-primary);
      box-shadow:var(--ag-shadow);
      pointer-events:none;opacity:0;visibility:hidden;
      transform:translateY(2px);
      transition:opacity .12s ease,transform .12s ease,visibility .12s ease;
      font-variant-numeric:tabular-nums;
    }
    #context-tooltip[data-visible="true"]{opacity:1;visibility:visible;transform:translateY(0)}
    .ctx-tip-title{font-size:var(--ag-fs-meta);line-height:1.35;font-weight:var(--ag-w-medium);color:var(--ag-text-muted);margin-bottom:3px}
    .ctx-tip-pct{font-size:var(--ag-fs-title);line-height:1.35;font-weight:var(--ag-w-semibold);color:var(--ag-text-primary)}
    #context-tooltip[data-anchor="context"] .ctx-tip-pct{color:var(--ag-custom-context-text,var(--ag-text-primary))}
    :host([data-occupancy="warn"]) #context-tooltip[data-anchor="context"] .ctx-tip-pct{color:var(--ag-ring-warn)}
    :host([data-occupancy="danger"]) #context-tooltip[data-anchor="context"] .ctx-tip-pct{color:var(--ag-ring-danger)}
    #context-tooltip[data-anchor="quota"][data-quota-tone="warn"] .ctx-tip-pct{color:var(--ag-warn)}
    #context-tooltip[data-anchor="quota"][data-quota-tone="danger"] .ctx-tip-pct{color:var(--ag-danger)}
    .ctx-tip-detail{font-size:var(--ag-fs-body);line-height:1.4;font-weight:var(--ag-w-regular);color:var(--ag-text-secondary);margin-top:2px}
    .ctx-tip-detail:empty{display:none}

    /* 窄屏溢出菜单浮层 */
    #overflow-menu{
      position:fixed;top:36px;right:12px;z-index:2147483500;
      width:220px;padding:5px;border-radius:var(--ag-radius-lg);
      border:1px solid var(--ag-border);
      background:var(--ag-surface);color:var(--ag-text-primary);
      box-shadow:var(--ag-shadow);
    }
    .overflow-item{
      width:100%;display:flex;align-items:center;justify-content:space-between;
      padding:7px 9px;border-radius:var(--ag-radius-md);font-size:var(--ag-fs-body);color:var(--ag-text-secondary);
      text-align:left;transition:background-color .12s ease,color .12s ease;
    }
    .overflow-item:hover,.overflow-item:focus-visible{background:var(--ag-toolbar-bg-hover);color:var(--ag-text-primary)}
    .overflow-item-label{display:flex;align-items:center;gap:6px;font-weight:var(--ag-w-medium)}
    .overflow-item-val{font-weight:var(--ag-w-semibold);font-variant-numeric:tabular-nums;color:var(--ag-text-primary)}

    /* ===== 颜色选取器（仅由热力图图例色块触发） ===== */
    #color-picker-popover{
      position:fixed;z-index:2147483640;width:304px;
      background:var(--ag-surface);color:var(--ag-text-primary);
      border:1px solid var(--ag-border);border-radius:var(--ag-radius-lg);
      box-shadow:var(--ag-shadow);padding:12px;
      user-select:none;
    }
    .cp-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:9px}
    .cp-title{font-size:var(--ag-fs-title);font-weight:var(--ag-w-semibold);color:var(--ag-text-primary);display:flex;align-items:center;gap:6px}
    .cp-target-lbl{font-size:var(--ag-fs-meta);font-weight:var(--ag-w-regular);color:var(--ag-text-muted)}
    .cp-toolbar{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:9px}
    .cp-eyedropper-btn{
      display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:var(--ag-radius-full);
      border:1px solid var(--ag-border);background:transparent;color:var(--ag-text-primary);
      font-size:var(--ag-fs-body);font-weight:var(--ag-w-medium);flex-shrink:0;
    }
    .cp-eyedropper-btn:hover{background:var(--ag-toolbar-bg-hover)}
    .cp-presets{display:flex;align-items:center;gap:5px}
    .cp-preset-dot{width:16px;height:16px;border-radius:50%;border:1px solid var(--ag-hairline-strong);padding:0;transition:transform .12s ease}
    .cp-preset-dot:hover{transform:scale(1.16)}
    .cp-stage{display:grid;grid-template-columns:16px 1fr;gap:8px;margin-bottom:8px}
    .cp-side-preview{border-radius:var(--ag-radius-sm);border:1px solid var(--ag-hairline);background:#652ab7}
    .cp-sv-area{
      position:relative;height:132px;border-radius:var(--ag-radius-md);overflow:hidden;cursor:crosshair;
      border:1px solid var(--ag-hairline);
      background-color:#ff0000;
      background-image:linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,transparent);
    }
    .cp-sv-thumb{
      position:absolute;width:12px;height:12px;border-radius:50%;
      border:2px solid #fff;box-shadow:0 0 3px rgba(0,0,0,0.75);
      transform:translate(-50%,-50%);pointer-events:none;left:50%;top:50%;
    }
    .cp-hue-wrap{
      position:relative;height:12px;border-radius:var(--ag-radius-full);margin-bottom:10px;cursor:ew-resize;
      border:1px solid var(--ag-hairline);
      background:linear-gradient(to right,#ff0000 0%,#ffff00 17%,#00ff00 33%,#00ffff 50%,#0000ff 67%,#ff00ff 83%,#ff0000 100%);
    }
    .cp-hue-thumb{
      position:absolute;top:50%;width:12px;height:12px;border-radius:50%;
      background:#fff;border:2px solid rgba(0,0,0,0.45);box-shadow:0 1px 3px rgba(0,0,0,0.5);
      transform:translate(-50%,-50%);pointer-events:none;left:0%;
    }
    .cp-rows{display:flex;flex-direction:column;gap:0;border-top:1px solid var(--ag-hairline)}
    .cp-row{display:grid;grid-template-columns:36px 1fr auto;align-items:center;gap:6px;padding:5px 2px;border-bottom:1px solid var(--ag-hairline)}
    .cp-fmt-lbl{font-size:var(--ag-fs-meta);font-weight:var(--ag-w-semibold);color:var(--ag-text-muted)}
    .cp-fmt-input{
      width:100%;border:0;background:transparent;color:var(--ag-text-primary);
      font-family:var(--ag-font-mono);font-size:var(--ag-fs-body);
      outline:none;padding:1px 2px;
    }
    .cp-copy-btn{color:var(--ag-text-muted);font-size:var(--ag-fs-meta);padding:2px 6px;border-radius:var(--ag-radius-full)}
    .cp-copy-btn:hover{color:var(--ag-text-primary);background:var(--ag-toolbar-bg-hover)}
    .cp-footer{display:flex;justify-content:space-between;align-items:center;margin-top:8px}
    .cp-status{font-size:var(--ag-fs-meta);color:var(--ag-text-muted)}
    .color-reset-btn{
      font-size:var(--ag-fs-meta);padding:2px 9px;border-radius:var(--ag-radius-full);
      border:1px solid var(--ag-border);color:var(--ag-text-muted);
    }
    .color-reset-btn:hover{color:var(--ag-text-primary);background:var(--ag-toolbar-bg-hover)}

    /* ===== 弹出面板：Onyx raised 表面 + 12px 圆角 + 去盒化 ===== */
    .ag-panel{
      box-sizing:border-box;
      position:fixed;top:38px;left:auto;right:16px;z-index:2147483500;
      max-width:calc(100vw - 24px);max-height:calc(100vh - 52px);
      overflow:auto;border:1px solid var(--ag-border);border-radius:var(--ag-radius-lg);
      background:var(--ag-surface);color:var(--ag-text-primary);box-shadow:var(--ag-shadow);padding:14px 16px 12px;
      font-size:var(--ag-fs-body);
      opacity:1;transform:translateY(0);visibility:visible;pointer-events:auto;
      transition:opacity .14s ease,transform .14s ease,visibility .14s ease;
      contain:layout paint;
    }
    #panel{width:450px}
    #panel-tokens{width:730px}
    #panel-quota{width:372px}
    #panel-quota-title{flex-shrink:0}
    #panel-quota-pill{overflow:hidden;text-overflow:ellipsis;min-width:0}
    .ag-panel[hidden]{display:block!important;opacity:0;transform:translateY(-4px);visibility:hidden;pointer-events:none}

    /* 面板 3: 订阅配额 / API Key 余额定锚轻量浮层 */
    .q-group{padding:8px 0;border-bottom:1px solid var(--ag-hairline)}
    .q-group:first-child{padding-top:1px}
    .q-group:last-child{border-bottom:0;padding-bottom:2px}
    .q-group-hdr{display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:5px}
    .q-group-name{font-size:var(--ag-fs-body);font-weight:var(--ag-w-semibold);color:var(--ag-text-primary);display:inline-flex;align-items:center;gap:6px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .q-active-dot{width:5px;height:5px;border-radius:50%;background:var(--ag-accent);flex-shrink:0}
    .q-bucket{margin-top:6px}
    .q-bucket-top{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:var(--ag-fs-meta);margin-bottom:3px;font-variant-numeric:tabular-nums}
    .q-bucket-lbl{color:var(--ag-text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
    .q-bucket-pct{font-weight:var(--ag-w-semibold);color:var(--ag-text-primary);flex-shrink:0}
    .q-bucket-pct[data-tone="warn"]{color:var(--ag-warn)}
    .q-bucket-pct[data-tone="danger"]{color:var(--ag-danger)}
    .q-bar-track{width:100%;height:3.5px;background:var(--ag-track-bg);border-radius:var(--ag-radius-full);overflow:hidden}
    .q-bar-fill{height:100%;border-radius:var(--ag-radius-full);background:var(--ag-ring-used-default);transition:width .22s ease,background-color .18s ease}
    .q-bar-fill[data-tone="warn"]{background:var(--ag-warn)}
    .q-bar-fill[data-tone="danger"]{background:var(--ag-danger)}
    .q-empty{font-size:var(--ag-fs-meta);color:var(--ag-text-muted);padding:8px 0;line-height:1.5}
    .ak-stats-val-warn{color:var(--ag-warn)!important}
    .ak-stats-val-danger{color:var(--ag-danger)!important}
    .ak-form{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}
    .ak-field{display:flex;flex-direction:column;gap:4px;min-width:0}
    .ak-lbl{font-size:var(--ag-fs-meta);color:var(--ag-text-muted);white-space:nowrap}
    .ak-input{
      width:100%;height:28px;padding:0 9px;border-radius:var(--ag-radius-md);
      border:1px solid var(--ag-border);background:var(--ag-well);color:var(--ag-text-primary);
      font-family:var(--ag-font-mono);font-size:var(--ag-fs-body);font-variant-numeric:tabular-nums;outline:none;
      transition:border-color .14s ease;
    }
    .ak-input:focus{border-color:var(--ag-accent)}
    .ak-actions{display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:10px;padding-top:9px;border-top:1px solid var(--ag-hairline)}
    .ak-actions-left{display:inline-flex;align-items:center;gap:5px}
    .ak-btn-primary{
      height:25px;padding:0 12px;border-radius:var(--ag-radius-full);
      background:var(--ag-accent);color:#ffffff;font-size:var(--ag-fs-meta);font-weight:var(--ag-w-semibold);
      transition:filter .12s ease;
    }
    .ak-btn-primary:hover{filter:brightness(1.08)}
    .ak-btn-ghost{
      height:25px;padding:0 9px;border-radius:var(--ag-radius-full);
      border:1px solid var(--ag-border);color:var(--ag-text-secondary);font-size:var(--ag-fs-meta);
      transition:background-color .12s ease,color .12s ease;
    }
    .ak-btn-ghost:hover{background:var(--ag-toolbar-bg-hover);color:var(--ag-text-primary)}
    .ak-meta{font-size:var(--ag-fs-meta);color:var(--ag-text-muted);margin-top:7px;line-height:1.45;font-variant-numeric:tabular-nums}
    .tm-weight-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:9px}
    .tm-seg-group{display:inline-flex;align-items:center;padding:2px;border-radius:var(--ag-radius-full);background:var(--ag-well);border:1px solid var(--ag-border);gap:2px}
    .tm-seg-btn{
      height:21px;padding:0 9px;border-radius:var(--ag-radius-full);
      font-size:10.5px;color:var(--ag-text-muted);font-variant-numeric:tabular-nums;
      transition:background-color .12s ease,color .12s ease;
    }
    .tm-seg-btn:hover{color:var(--ag-text-primary)}
    .tm-seg-btn[data-active="true"]{background:var(--ag-accent);color:#ffffff;font-weight:var(--ag-w-semibold)}
    .tm-exhausted-bar{
      margin-top:7px;padding:5px 8px;border-radius:var(--ag-radius-md);
      background:var(--ag-well);border:1px solid var(--ag-border);
      font-size:10.5px;color:var(--ag-warn);line-height:1.4;font-variant-numeric:tabular-nums;
    }
    .tm-exhausted-bar[hidden]{display:none!important}
    .kv-restart-bar{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding:7px 9px;margin-bottom:9px;border-radius:var(--ag-radius-md);
      background:var(--ag-well);border:1px solid var(--ag-border);
    }
    .kv-restart-bar[hidden]{display:none!important}
    .kv-restart-msg{font-size:var(--ag-fs-meta);color:var(--ag-warn);line-height:1.35;min-width:0;flex:1}
    .kv-relaunch-btn{flex-shrink:0;height:23px;padding:0 10px}
    .kv-sec{margin-top:10px;padding-top:9px;border-top:1px solid var(--ag-hairline)}
    .kv-sec[hidden]{display:none!important}
    .kv-hdr{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}
    .kv-title{font-size:var(--ag-fs-meta);font-weight:var(--ag-w-semibold);color:var(--ag-text-secondary)}
    .kv-link-btn{
      font-size:var(--ag-fs-meta);color:var(--ag-accent);font-weight:var(--ag-w-medium);
      height:22px;padding:0 6px;border-radius:var(--ag-radius-full);
      transition:background-color .12s ease;
    }
    .kv-link-btn:hover{background:var(--ag-toolbar-bg-hover)}
    .kv-list{display:flex;flex-direction:column;gap:4px;max-height:220px;overflow-y:auto}
    .kv-list:empty{display:none}
    .kv-row{
      display:flex;align-items:center;justify-content:space-between;gap:6px;
      min-height:28px;padding:3px 7px;border-radius:var(--ag-radius-md);
      background:var(--ag-well);border:1px solid transparent;
    }
    .kv-row[data-active="true"]{border-color:var(--ag-border)}
    .kv-row.kv-row-acct{flex-direction:column;align-items:stretch;gap:4px;padding:7px 9px}
    .kv-acct-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
    .kv-acct-id{display:flex;align-items:center;gap:6px;min-width:0;flex:1}
    .kv-acct-email{font-size:12px;font-weight:600;color:var(--ag-text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .kv-acct-sub{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;font-variant-numeric:tabular-nums;color:var(--ag-text-secondary)}
    .kv-acct-quota{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
    .kv-acct-quota[data-tone="warn"]{color:var(--ag-warn,#d97706)}
    .kv-acct-quota[data-tone="danger"]{color:var(--ag-danger,#dc2626)}
    .kv-divider{height:1px;background:var(--ag-hairline);margin:4px 2px}
    .kv-row-main{display:flex;align-items:center;gap:5px;min-width:0;flex:1;overflow:hidden}
    .kv-row-name{font-size:var(--ag-fs-meta);font-weight:var(--ag-w-medium);color:var(--ag-text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .kv-row-mask{font-family:var(--ag-font-mono);font-size:10.5px;color:var(--ag-text-muted);flex-shrink:0}
    .kv-row-bal{font-family:var(--ag-font-mono);font-size:10.5px;color:var(--ag-text-secondary);flex-shrink:0;font-variant-numeric:tabular-nums}
    .kv-row-bal[data-tone="warn"]{color:var(--ag-warn)}
    .kv-row-bal[data-tone="danger"]{color:var(--ag-danger)}
    .kv-row-ops{display:inline-flex;align-items:center;gap:4px;flex-shrink:0}
    .kv-tag{font-size:10.5px;color:var(--ag-text-muted);padding:0 4px;white-space:nowrap}
    .kv-tag[data-tone="accent"]{color:var(--ag-accent);font-weight:var(--ag-w-medium)}
    .kv-tag[data-tone="warn"]{color:var(--ag-warn);font-weight:var(--ag-w-medium)}
    .kv-mini-btn{
      height:21px;padding:0 8px;border-radius:var(--ag-radius-full);
      border:1px solid var(--ag-border);color:var(--ag-text-secondary);font-size:10.5px;
      transition:background-color .12s ease,color .12s ease,border-color .12s ease;
    }
    .kv-mini-btn:hover{background:var(--ag-toolbar-bg-hover);color:var(--ag-text-primary)}
    .kv-mini-btn:disabled{opacity:0.5;pointer-events:none}
    .kv-del-btn{
      height:21px;min-width:21px;padding:0 5px;border-radius:var(--ag-radius-full);
      color:var(--ag-text-muted);font-size:11px;line-height:1;
      transition:background-color .12s ease,color .12s ease;
    }
    .kv-del-btn:hover{background:var(--ag-toolbar-bg-hover);color:var(--ag-danger)}
    .kv-del-btn[data-confirm="true"]{color:var(--ag-danger);font-size:10.5px;border:1px solid var(--ag-danger);padding:0 6px}
    .kv-add-form{display:flex;flex-direction:column;gap:6px;margin-top:7px;padding-top:7px;border-top:1px solid var(--ag-hairline)}
    .kv-add-form[hidden]{display:none!important}
    .kv-key-row{display:flex;align-items:center;gap:5px}
    .kv-key-input{flex:1;min-width:0}
    .kv-paste-btn{flex-shrink:0;height:28px;padding:0 9px;border-radius:var(--ag-radius-md)}
    .kv-sub-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}
    .kv-add-actions{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:2px}
    .kv-add-actions-right{display:inline-flex;align-items:center;gap:5px}
    .kv-sec-note{font-size:10.5px;color:var(--ag-text-muted);line-height:1.4}
    .kv-msg{font-size:var(--ag-fs-meta);color:var(--ag-text-muted);line-height:1.4;margin-top:4px}
    .kv-msg[hidden]{display:none!important}
    .kv-msg[data-tone="danger"]{color:var(--ag-danger)}
    .kv-msg[data-tone="warn"]{color:var(--ag-warn)}
    .kv-msg[data-tone="accent"]{color:var(--ag-accent)}

    .panel-header-bar{display:flex;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid var(--ag-hairline);padding-bottom:9px;margin-bottom:11px}
    .panel-title{display:flex;align-items:baseline;gap:6px;min-width:0}
    .panel-title-text{margin:0;font-size:var(--ag-fs-title);font-weight:var(--ag-w-semibold);color:var(--ag-text-primary);letter-spacing:-0.01em}
    .panel-header-actions{display:flex;align-items:center;gap:4px;flex-shrink:0}
    .panel-icon-btn{
      color:var(--ag-text-muted);font-size:var(--ag-fs-meta);line-height:1;font-weight:var(--ag-w-medium);
      height:24px;padding:0 9px;border-radius:var(--ag-radius-full);
      transition:background-color .14s ease,color .14s ease;
      display:inline-flex;align-items:center;justify-content:center;gap:3px;
    }
    .panel-icon-btn:hover{color:var(--ag-text-primary);background:var(--ag-toolbar-bg-hover)}
    .panel-close-btn{width:24px;padding:0}
    .panel-close-btn svg{width:12px;height:12px;display:block}

    h4{margin:0;font-size:var(--ag-fs-body);font-weight:var(--ag-w-semibold);color:var(--ag-text-secondary)}
    p{margin:5px 0;color:var(--ag-text-muted)}
    dl{margin:0}
    dt{color:var(--ag-text-muted)}
    dd{margin:0;color:var(--ag-text-primary);font-variant-numeric:tabular-nums}

    /* 平铺分区（无框）+ 1px 细分割线 */
    .sec{border-bottom:1px solid var(--ag-hairline);padding:1px 0 11px;margin:0 0 11px}
    .key-header{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}
    .key-title{font-size:var(--ag-fs-body);font-weight:var(--ag-w-semibold);color:var(--ag-text-secondary);display:flex;align-items:center;gap:6px}
    .key-pill{
      font-size:var(--ag-fs-meta);font-weight:var(--ag-w-medium);line-height:1.5;
      padding:0 8px;border-radius:var(--ag-radius-full);border:1px solid transparent;white-space:nowrap;
    }
    .pill-muted{color:var(--ag-text-muted);background:transparent;border-color:var(--ag-border)}
    .pill-good{color:var(--ag-text-muted);background:transparent;border-color:var(--ag-border)}
    .pill-warn{color:var(--ag-warn);background:transparent;border-color:var(--ag-border)}
    .pill-danger{color:var(--ag-danger);background:transparent;border-color:var(--ag-border)}
    button.key-pill{transition:border-color .14s ease,color .14s ease}
    button.key-pill:hover{color:var(--ag-text-primary);border-color:var(--ag-hairline-strong)}
    button.key-pill[data-mode="standard"]{color:var(--ag-accent);border-color:color-mix(in srgb,var(--ag-accent) 55%,transparent)}

    .key-bar-track{width:100%;height:4px;background:var(--ag-custom-ring-track,var(--ag-track-bg));border-radius:var(--ag-radius-full);overflow:hidden;margin-bottom:8px}
    .key-bar-fill{height:100%;width:0%;border-radius:var(--ag-radius-full);background:var(--ag-custom-ring-used,var(--ag-ring-used-default));transition:width .24s ease,background-color .2s ease}
    :host([data-occupancy="warn"]) .key-bar-fill{background:var(--ag-ring-warn)}
    :host([data-occupancy="danger"]) .key-bar-fill{background:var(--ag-ring-danger)}

    /* 活动上下文构成微条：中性色阶 + 唯一暖陶强调（最大分量） */
    .ctx-breakdown{margin:0 0 9px;padding:0}
    .ctx-breakdown-bar{display:flex;width:100%;height:3px;border-radius:var(--ag-radius-full);overflow:hidden;background:var(--ag-track-bg);gap:1.5px;margin-bottom:5px}
    .bd-seg{height:100%;display:block;transition:width .22s ease;background:color-mix(in srgb,var(--ag-text-muted) 45%,transparent)}
    .bd-seg[data-rank="0"]{background:var(--ag-accent)}
    .bd-seg[data-rank="1"]{background:color-mix(in srgb,var(--ag-text-muted) 80%,transparent)}
    .bd-seg[data-rank="2"]{background:color-mix(in srgb,var(--ag-text-muted) 58%,transparent)}
    .bd-seg[data-rank="3"]{background:color-mix(in srgb,var(--ag-text-muted) 40%,transparent)}
    .bd-seg[data-rank="4"],.bd-seg[data-rank="5"]{background:color-mix(in srgb,var(--ag-text-muted) 28%,transparent)}
    .ctx-breakdown-meta{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:var(--ag-fs-meta);color:var(--ag-text-muted);font-variant-numeric:tabular-nums}
    .ctx-breakdown-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
    .ctx-meta-right{display:inline-flex;align-items:center;gap:8px;flex-shrink:0}
    .ctx-compact-note{color:var(--ag-text-secondary);cursor:default}
    .ctx-cache-hit{color:var(--ag-text-secondary);font-weight:var(--ag-w-medium)}

    .key-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0;text-align:left;padding:1px 0}
    .key-stats.cols-4{grid-template-columns:repeat(4,minmax(0,1fr))}
    .key-stat{padding:1px 10px 1px 0;min-width:0}
    .key-stat + .key-stat{border-left:1px solid var(--ag-hairline);padding-left:12px}
    .key-stat-label{font-size:var(--ag-fs-meta);color:var(--ag-text-muted);margin-bottom:2px;white-space:nowrap}
    .key-stat-val{font-size:var(--ag-fs-title);font-weight:var(--ag-w-semibold);color:var(--ag-text-primary);font-variant-numeric:tabular-nums;letter-spacing:-0.01em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #key-used{color:var(--ag-custom-context-text,var(--ag-text-primary))}
    #speed-val{color:var(--ag-custom-speed,var(--ag-text-primary))}
    #speed-title{color:var(--ag-custom-speed,var(--ag-text-secondary))}
    .key-takeaway{font-size:var(--ag-fs-meta);color:var(--ag-text-secondary);margin-top:8px;line-height:1.45}
    .key-takeaway[data-quiet="true"]{display:none}

    #session-cost-summary .key-stat-val.accent{color:var(--ag-accent)}
    .sess-cost-meta{
      font-size:var(--ag-fs-meta);color:var(--ag-text-muted);margin-top:7px;
      display:flex;justify-content:space-between;align-items:center;gap:8px;
      font-variant-numeric:tabular-nums;
    }
    .sess-cost-meta-left{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ag-text-secondary);min-width:0}
    .sess-cost-meta-right{flex-shrink:0}
    .sess-tree{
      display:flex;justify-content:space-between;align-items:center;gap:8px;
      margin-top:7px;padding-top:7px;border-top:1px dashed var(--ag-hairline);
      font-size:var(--ag-fs-meta);color:var(--ag-text-muted);font-variant-numeric:tabular-nums;
    }
    .sess-tree-left{display:inline-flex;align-items:center;gap:6px;min-width:0;color:var(--ag-text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .sess-tree-left::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--ag-accent);flex-shrink:0;opacity:0.85}
    .sess-tree-right{flex-shrink:0}
    .sess-tree-total{color:var(--ag-text-primary);font-weight:var(--ag-w-semibold)}

    /* 明细折叠区：细线披露行 + 细线键值行（无嵌套盒） */
    .tech-drawer{margin-top:2px}
    .drawer-trigger{
      width:100%;display:flex;justify-content:space-between;align-items:center;
      padding:6px 2px;border-radius:var(--ag-radius-md);
      color:var(--ag-text-secondary);font-size:var(--ag-fs-body);font-weight:var(--ag-w-medium);
      transition:color .15s ease,background-color .15s ease;
    }
    .drawer-trigger:hover{color:var(--ag-text-primary)}
    .drawer-arrow{display:inline-flex;align-items:center;gap:4px;font-size:var(--ag-fs-meta);color:var(--ag-text-muted);font-weight:var(--ag-w-regular)}
    .drawer-chevron{width:10px;height:10px;transition:transform .16s ease}
    .drawer-trigger[aria-expanded="true"] .drawer-chevron{transform:rotate(180deg)}
    .drawer-body{margin-top:4px}
    .detail-meta-bar{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap}
    #model{overflow-wrap:anywhere;font-family:var(--ag-font-mono);font-size:var(--ag-fs-meta);font-weight:var(--ag-w-medium);color:var(--ag-text-secondary);margin:0}
    .detail-meta-right{display:flex;align-items:center;gap:8px}
    #updated{font-size:var(--ag-fs-meta);color:var(--ag-text-muted);margin:0;font-variant-numeric:tabular-nums}
    #refresh{border:1px solid var(--ag-border);border-radius:var(--ag-radius-full);color:var(--ag-text-secondary);font-size:var(--ag-fs-meta);padding:2px 10px;margin:0;transition:background-color .14s ease,color .14s ease}
    #refresh:hover:not(:disabled){background:var(--ag-toolbar-bg-hover);color:var(--ag-text-primary)}
    #refresh:disabled{opacity:0.5;cursor:default}
    #status{padding:2px 0 2px 9px;margin:0 0 9px;border-left:2px solid var(--ag-hairline-strong);color:var(--ag-text-secondary);font-size:var(--ag-fs-meta);line-height:1.45}
    #status[data-tone="warn"]{border-left-color:var(--ag-warn)}
    #status[data-tone="danger"]{border-left-color:var(--ag-danger)}
    .detail-sec-hdr{display:flex;justify-content:space-between;align-items:baseline;margin:11px 0 3px}
    .detail-sec-total{font-size:var(--ag-fs-meta);font-weight:var(--ag-w-semibold);color:var(--ag-text-primary);font-variant-numeric:tabular-nums}
    .detail-rows{display:grid;grid-template-columns:1fr 1fr;column-gap:16px;margin:0}
    .detail-row{display:flex;justify-content:space-between;align-items:baseline;gap:8px;padding:5px 0;border-bottom:1px solid var(--ag-hairline);font-size:var(--ag-fs-meta);min-width:0}
    .detail-row dt{white-space:nowrap}
    .detail-row dd{text-align:right;color:var(--ag-text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #note,#coverage{font-size:var(--ag-fs-meta);color:var(--ag-text-muted);margin:4px 0}
    #files{max-height:160px;overflow:auto}
    .file{padding:5px 0;border-top:1px solid var(--ag-hairline)}
    .file-name{overflow-wrap:anywhere;color:var(--ag-text-primary);font-size:var(--ag-fs-meta)}
    .file-detail{color:var(--ag-text-muted);font-size:var(--ag-fs-meta)}
    .file-unknown{color:var(--ag-warn);font-size:var(--ag-fs-meta)}

    /* ===== Token 用量一览（Panel B） ===== */
    #view-tokens{display:flex;flex-direction:column;gap:0}
    .pricing-mode-pill{
      display:inline-flex;align-items:center;gap:4px;
      font-size:var(--ag-fs-meta);font-weight:var(--ag-w-medium);line-height:1;
      height:24px;padding:0 10px;border-radius:var(--ag-radius-full);
      border:1px solid var(--ag-border);color:var(--ag-text-secondary);
      transition:border-color .14s ease,color .14s ease,background-color .14s ease;
    }
    .pricing-mode-pill:hover{color:var(--ag-text-primary);background:var(--ag-toolbar-bg-hover)}
    .pricing-mode-pill[data-mode="standard"]{border-color:color-mix(in srgb,var(--ag-accent) 55%,transparent);color:var(--ag-accent)}

    .token-stat-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0;border-bottom:1px solid var(--ag-hairline);padding:1px 0 12px;margin-bottom:12px}
    .t-card{padding:1px 12px 1px 0;display:flex;flex-direction:column;gap:3px;min-width:0}
    .t-card + .t-card{border-left:1px solid var(--ag-hairline);padding-left:12px}
    .t-card-lbl{font-size:var(--ag-fs-meta);color:var(--ag-text-muted);display:flex;justify-content:space-between;align-items:baseline;gap:6px;white-space:nowrap}
    .t-card-val{font-size:var(--ag-fs-hero);font-weight:var(--ag-w-semibold);color:var(--ag-text-primary);letter-spacing:-0.02em;font-variant-numeric:tabular-nums;line-height:1.2}
    #t-total-val{color:var(--ag-custom-token-total,var(--ag-text-primary))}
    .t-card-sub{font-size:var(--ag-fs-meta);color:var(--ag-text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
    .t-card-cost{font-size:var(--ag-fs-meta);font-weight:var(--ag-w-medium);color:var(--ag-text-secondary);font-variant-numeric:tabular-nums}

    .heatmap-section{padding:0}
    .heat-header{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}
    .heat-header-left{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;min-width:0}
    .heat-title{font-size:var(--ag-fs-title);font-weight:var(--ag-w-semibold);color:var(--ag-text-primary)}
    .first-use-badge{font-size:var(--ag-fs-meta);color:var(--ag-text-muted);font-variant-numeric:tabular-nums}
    .heat-win-nav{display:inline-flex;align-items:center;gap:4px;font-size:var(--ag-fs-meta);color:var(--ag-text-muted);font-variant-numeric:tabular-nums}
    .heat-nav-btn{
      width:20px;height:20px;border-radius:var(--ag-radius-full);color:var(--ag-text-secondary);
      font-size:var(--ag-fs-body);line-height:1;display:inline-flex;align-items:center;justify-content:center;
    }
    .heat-nav-btn:hover:not(:disabled){background:var(--ag-toolbar-bg-hover);color:var(--ag-text-primary)}
    .heat-nav-btn:disabled{opacity:0.3;cursor:default}

    /* Onyx 分段控件：well 底槽 + raised key 滑块 */
    .heat-tabs{
      position:relative;display:inline-flex;align-items:center;
      background:var(--ag-well);border:1px solid var(--ag-well-border);box-shadow:var(--ag-well-shadow);
      border-radius:var(--ag-radius-full);padding:2px;gap:0;user-select:none;
    }
    .heat-tab-thumb{
      position:absolute;top:2px;bottom:2px;left:0;width:0;
      border-radius:var(--ag-radius-full);
      background:var(--ag-key);box-shadow:var(--ag-key-shadow);
      pointer-events:none;
      transition:transform 200ms cubic-bezier(0.2,0.8,0.2,1),width 200ms cubic-bezier(0.2,0.8,0.2,1);
      will-change:transform,width;
    }
    .heat-tab-btn{
      position:relative;z-index:1;
      color:var(--ag-text-muted);font-size:var(--ag-fs-meta);font-weight:var(--ag-w-medium);
      height:22px;padding:0 10px;border-radius:var(--ag-radius-full);
      transition:color .14s ease;white-space:nowrap;
    }
    .heat-tab-btn:hover{color:var(--ag-text-primary)}
    .heat-tab-btn.active{color:var(--ag-text-primary);font-weight:var(--ag-w-semibold)}
    .heat-tab-btn:focus-visible{outline:2px solid var(--ag-focus);outline-offset:0}

    .heat-scroll-box{overflow-x:hidden;overflow-y:hidden;padding:6px 6px 4px 6px}
    .heat-grid-cols{display:grid;width:100%;height:84px;gap:4px;box-sizing:border-box}
    .heat-week-col{display:grid;gap:4px;min-width:0}
    .heat-cell{
      width:100%;height:100%;min-height:8px;border-radius:3px;
      background:var(--ag-heat-lvl-0);cursor:pointer;
      display:flex;align-items:center;justify-content:center;
      transition:transform .12s ease,filter .12s ease;
      box-sizing:border-box;user-select:none;overflow:hidden;
    }
    .heat-cell:hover,.heat-cell:focus-visible{transform:scale(1.08);z-index:5;outline:1.5px solid var(--ag-heat-outline);outline-offset:0;filter:brightness(1.06)}
    .heat-cell.is-future{opacity:0.28}
    .heat-cell.is-today{outline:1.5px solid var(--ag-accent);outline-offset:1px}
    .heat-cell-lbl{
      font-size:var(--ag-fs-meta);font-weight:var(--ag-w-semibold);
      color:var(--ag-heat-ink);text-shadow:var(--ag-heat-ink-shadow);
      pointer-events:none;line-height:1;letter-spacing:-0.01em;font-variant-numeric:tabular-nums;
    }
    .heat-cell.lvl-0 .heat-cell-lbl{color:var(--ag-text-muted);text-shadow:none;font-weight:var(--ag-w-medium)}
    :host([data-theme="light"]) .heat-cell.lvl-3 .heat-cell-lbl,
    :host([data-theme="light"]) .heat-cell.lvl-4 .heat-cell-lbl,
    :host([data-theme="light"]) .heat-cell.lvl-3 .heat-month-cell-num,
    :host([data-theme="light"]) .heat-cell.lvl-4 .heat-month-cell-num{color:#ffffff;text-shadow:none}
    .lvl-0{background:var(--ag-heat-lvl-0)}
    .lvl-1{background:var(--ag-heat-lvl-1)}
    .lvl-2{background:var(--ag-heat-lvl-2)}
    .lvl-3{background:var(--ag-heat-lvl-3)}
    .lvl-4{background:var(--ag-heat-lvl-4)}

    .heat-months{position:relative;height:16px;margin-top:4px;font-size:var(--ag-fs-meta);color:var(--ag-text-muted);overflow:hidden}
    .heat-month-item{position:absolute;white-space:nowrap}

    #h-weekly-box{display:none;height:105px;align-items:flex-end;gap:6px;border-bottom:1px solid var(--ag-hairline);padding-bottom:3px}
    .w-bar-col{flex:1;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:4px;cursor:pointer;min-width:0}
    .w-bar-track{width:100%;flex:1;display:flex;align-items:flex-end;justify-content:center}
    .w-bar-fill{width:100%;max-width:48px;border-radius:3px 3px 0 0;background:var(--ag-heat-lvl-0);min-height:4px;transition:height .22s ease,background-color .14s ease}
    .w-bar-lbl{font-size:var(--ag-fs-meta);color:var(--ag-text-muted);white-space:nowrap;line-height:1;font-variant-numeric:tabular-nums}
    .w-bar-col:hover .w-bar-fill{filter:brightness(1.08);outline:1.5px solid var(--ag-heat-outline)}
    .w-bar-col:hover .w-bar-lbl{color:var(--ag-text-primary)}

    #h-monthly-box{display:none;height:105px;width:100%;box-sizing:border-box;align-items:center;justify-content:center}
    .heat-month-grid{display:grid;width:100%;height:100%;align-content:center;justify-content:center}
    .heat-month-cell{display:flex;align-items:center;justify-content:center;border-radius:3px;cursor:pointer;transition:transform .12s ease}
    .heat-month-cell:hover{transform:scale(1.12);z-index:5;outline:1.5px solid var(--ag-heat-outline)}
    .heat-month-cell-num{font-size:var(--ag-fs-meta);font-weight:var(--ag-w-semibold);color:var(--ag-heat-ink);text-shadow:var(--ag-heat-ink-shadow);pointer-events:none;font-variant-numeric:tabular-nums}
    .heat-cell.lvl-0 .heat-month-cell-num{color:var(--ag-text-muted);text-shadow:none}

    #h-yearly-box{display:none;height:105px;width:100%;box-sizing:border-box;align-items:center;justify-content:center}
    .heat-yearly-svg{width:100%;height:105px;display:block;overflow:visible}
    @keyframes bubblePopIn{0%{transform:scale(0.65);opacity:0}100%{transform:scale(1);opacity:1}}
    .heat-yearly-bubble-group{transform-origin:center center;animation:bubblePopIn 0.2s cubic-bezier(0.16,1,0.3,1) both;cursor:pointer}
    .heat-yearly-bubble-group:hover circle.bubble-main{filter:brightness(1.12);stroke:var(--ag-text-primary);stroke-width:1.5px}

    #h-cum-box{display:none;height:105px;position:relative}
    canvas#h-cum-canvas{width:100%;height:105px;display:block;cursor:crosshair}

    /* 区间账本：指标行 + 模型构成条 + 构成说明（单层细线，无嵌套盒） */
    .heat-ledger{margin-top:10px;padding-top:9px;border-top:1px solid var(--ag-hairline);display:flex;flex-direction:column;gap:7px}
    .heat-summary-bar{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:var(--ag-fs-meta)}
    .heat-sum-left{display:inline-flex;align-items:baseline;gap:14px;flex-wrap:wrap;min-width:0}
    .heat-sum-item{display:inline-flex;align-items:baseline;gap:5px}
    .heat-sum-label{color:var(--ag-text-muted);font-size:var(--ag-fs-meta)}
    .heat-sum-val{color:var(--ag-text-primary);font-weight:var(--ag-w-semibold);font-variant-numeric:tabular-nums}
    .heat-sum-cost{cursor:pointer;border-radius:var(--ag-radius-full);padding:1px 8px;margin-right:-8px;transition:background-color .14s ease}
    .heat-sum-cost:hover{background:var(--ag-toolbar-bg-hover)}
    #h-sum-cost{font-size:var(--ag-fs-title);color:var(--ag-text-primary)}
    .cost-breakdown-strip{display:flex;flex-direction:column;gap:5px}
    .cost-model-bar{display:flex;width:100%;height:4px;border-radius:var(--ag-radius-full);overflow:hidden;background:var(--ag-track-bg);gap:1.5px}
    .cost-model-seg{height:100%;display:block;transition:width .2s ease}
    .cost-meta-row{
      display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;
      font-size:var(--ag-fs-meta);color:var(--ag-text-muted);font-variant-numeric:tabular-nums;
    }
    .cost-model-legend{color:var(--ag-text-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
    .cost-io-savings{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;color:var(--ag-text-muted)}
    .cost-saved-hl{color:var(--ag-text-secondary);font-weight:var(--ag-w-medium)}

    .heat-footer-bar{display:flex;justify-content:space-between;align-items:center;margin-top:9px;font-size:var(--ag-fs-meta);color:var(--ag-text-muted);flex-wrap:wrap;gap:8px}
    .heat-inline-presets{display:inline-flex;align-items:center;gap:2px}
    .heat-mini-preset{
      width:20px;height:20px;border-radius:var(--ag-radius-full);
      display:inline-flex;align-items:center;justify-content:center;
      transition:background-color .12s ease;
    }
    .heat-mini-preset:hover{background:var(--ag-toolbar-bg-hover)}
    .heat-mini-dot{width:8px;height:8px;border-radius:50%;display:inline-block;flex-shrink:0;opacity:0.75;transition:opacity .12s ease,box-shadow .12s ease}
    .heat-mini-preset:hover .heat-mini-dot{opacity:1}
    .heat-mini-preset[data-active="true"] .heat-mini-dot{opacity:1;box-shadow:0 0 0 2px var(--ag-surface),0 0 0 3px var(--ag-hairline-strong)}
    .heat-legend-scale{display:flex;align-items:center;gap:3px}
    .heat-leg-swatch{
      width:10px;height:10px;padding:0;border-radius:2.5px;
      background:var(--swatch-color,var(--ag-heat-lvl-0));
      flex-shrink:0;
      transition:transform .12s ease,box-shadow .12s ease;
    }
    .heat-leg-swatch:hover{transform:scale(1.3);box-shadow:0 0 0 1px var(--ag-text-primary)}
    .heat-leg-swatch[data-custom="true"]{box-shadow:0 0 0 1px var(--ag-text-secondary)}

    /* 主会话排行（含子代理 / swarm / btw 汇总） */
    .top-sessions{margin-top:12px;padding-top:10px;border-top:1px solid var(--ag-hairline)}
    .ts-header{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:4px}
    .ts-title-h{font-size:var(--ag-fs-body);font-weight:var(--ag-w-semibold);color:var(--ag-text-secondary)}
    .ts-meta{font-size:var(--ag-fs-meta);color:var(--ag-text-muted);font-variant-numeric:tabular-nums}
    .ts-list{display:flex;flex-direction:column}
    .ts-row{
      display:grid;grid-template-columns:minmax(0,1fr) auto 64px 76px;align-items:baseline;gap:10px;
      padding:5px 0;border-bottom:1px solid var(--ag-hairline);font-size:var(--ag-fs-meta);font-variant-numeric:tabular-nums;
    }
    .ts-row:last-child{border-bottom:0}
    .ts-name{color:var(--ag-text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:flex;align-items:center;gap:6px;min-width:0}
    .ts-name-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .ts-row[data-current="true"] .ts-name::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--ag-accent);flex-shrink:0}
    .ts-sub{color:var(--ag-text-muted);white-space:nowrap}
    .ts-tok{color:var(--ag-text-secondary);text-align:right}
    .ts-cost{color:var(--ag-text-primary);font-weight:var(--ag-w-semibold);text-align:right}
    .ts-more{margin-top:4px;font-size:var(--ag-fs-meta);color:var(--ag-text-muted);padding:2px 8px;border-radius:var(--ag-radius-full)}
    .ts-more:hover{color:var(--ag-text-primary);background:var(--ag-toolbar-bg-hover)}

    /* 窄面板（effW < 560px）：统计卡 2×2 与分段控件横向滚动 */
    #panel-tokens[data-size="s"] .token-stat-cards{grid-template-columns:repeat(2,minmax(0,1fr));row-gap:10px}
    #panel-tokens[data-size="s"] .t-card:nth-child(3){border-left:0;padding-left:0}
    #panel-tokens[data-size="s"] .heat-tabs{max-width:100%;overflow-x:auto}
    #panel-tokens[data-size="s"] .ts-row{grid-template-columns:minmax(0,1fr) 56px 70px}
    #panel-tokens[data-size="s"] .ts-sub{display:none}

    /* ===== 热力图统一浮层（5 个视图共用，纯中文，视口内夹紧） ===== */
    .heat-popover{
      position:fixed;left:0;top:0;pointer-events:none;
      min-width:180px;max-width:280px;
      background:var(--ag-surface);border:1px solid var(--ag-border);border-radius:var(--ag-radius-lg);
      padding:8px 12px 9px;box-shadow:var(--ag-shadow);z-index:2147483600;opacity:0;
      transition:opacity .12s ease;font-variant-numeric:tabular-nums;
    }
    .pop-date{font-size:var(--ag-fs-meta);color:var(--ag-text-muted)}
    .pop-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:2px 0 6px}
    .pop-val{font-size:var(--ag-fs-title);font-weight:var(--ag-w-semibold);color:var(--ag-text-primary);white-space:nowrap}
    .pop-cost{font-size:var(--ag-fs-body);font-weight:var(--ag-w-semibold);color:var(--ag-text-secondary);white-space:nowrap}
    .pop-det{display:grid;grid-template-columns:repeat(3,auto);justify-content:space-between;gap:12px;font-size:var(--ag-fs-meta)}
    .pop-det-col{display:inline-flex;flex-direction:column;align-items:flex-start;gap:1px}
    .pop-det-trans{font-size:var(--ag-fs-meta);color:var(--ag-text-muted);line-height:1.3;white-space:nowrap}
    .pop-det-val{font-size:var(--ag-fs-body);font-weight:var(--ag-w-medium);color:var(--ag-text-primary);white-space:nowrap}
    .pop-note{font-size:var(--ag-fs-meta);color:var(--ag-text-muted);margin-top:5px}
    .pop-model{font-size:var(--ag-fs-meta);color:var(--ag-text-secondary);margin-top:6px;padding-top:5px;border-top:1px solid var(--ag-hairline);line-height:1.4}

    @media (prefers-reduced-motion: reduce){
      *,.ag-unit,.ring-fill,.key-bar-fill,.ag-panel,#context-tooltip,.heat-cell,.w-bar-fill,.heat-tab-thumb{
        transition:none!important;animation:none!important;
      }
    }
  </style>

  <!-- 顶部基本单元 1: 上下文小圆环与直显用量 -->
  <button id="badge" class="ag-unit ag-unit-ring" type="button" aria-label="会话与上下文统计" aria-describedby="context-tooltip" aria-expanded="false">
    <svg id="ring-svg" class="ring-svg" width="14" height="14" viewBox="0 0 18 18" aria-hidden="true">
      <circle id="ring-track" class="ring-track" cx="9" cy="9" r="6.5" fill="none" stroke-width="2.3"></circle>
      <circle id="ring-fill" class="ring-fill" cx="9" cy="9" r="6.5" fill="none" stroke-width="2.3" stroke-linecap="butt" transform="rotate(-90 9 9)" stroke-dasharray="3.2 4.97"></circle>
    </svg>
    <span id="context-amount">--</span>
    <div id="bar-wrap" class="sr-only" aria-hidden="true"><div id="bar-fill" class="meter-bar-fill"></div></div>
    <span id="amount" class="sr-only">读取中…</span>
    <span id="hover-wrap" class="sr-only"><span id="hover-extra"></span></span>
  </button>

  <!-- 顶部基本单元 2: 输出速度 -->
  <button id="badge-speed" class="ag-unit" type="button" aria-label="模型输出速度与耗时统计" aria-describedby="context-tooltip" aria-expanded="false">
    <span class="speed-icon" aria-hidden="true"><svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 1.5L3.5 9h4.5l-1 5.5L12.5 7H8l1-5.5z"/></svg></span>
    <span id="speed-amount">-- tok/s</span>
    <span id="speed-hover-extra" class="sr-only"></span>
  </button>

  <!-- 顶部基本单元 3: 弹药余量槽（账号订阅 5h/7d 短板配额 ⇄ API Key 实时倒扣余额，一槽双态） -->
  <button id="badge-quota" class="ag-unit" type="button" hidden data-mode="subscription" data-ring="on" data-tone="normal" aria-label="订阅配额与 API Key 余额" aria-describedby="context-tooltip" aria-expanded="false">
    <span id="quota-ring-wrap" class="quota-ring-wrap" aria-hidden="true">
      <svg id="quota-ring-svg" class="quota-ring-svg" width="14" height="14" viewBox="0 0 18 18" aria-hidden="true">
        <circle class="quota-ring-track" cx="9" cy="9" r="6.5" fill="none" stroke-width="2.3"></circle>
        <circle id="quota-ring-fill" class="quota-ring-fill" cx="9" cy="9" r="6.5" fill="none" stroke-width="2.3" stroke-linecap="butt" transform="rotate(-90 9 9)" stroke-dasharray="0 40.84"></circle>
      </svg>
    </span>
    <span id="quota-key-icon" class="quota-key-icon" hidden aria-hidden="true">
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="5.5" cy="10.5" r="3"></circle>
        <path d="M7.7 8.3L13.5 2.5M11.2 4.8l1.8 1.8M13 3l1.5 1.5"></path>
      </svg>
    </span>
    <span id="quota-amount">--</span>
    <span id="quota-pending-dot" class="quota-pending-dot" hidden aria-hidden="true"></span>
  </button>

  <!-- 顶部基本单元 4: 累计 Token 用量 -->
  <button id="badge-tokens" class="ag-unit" type="button" aria-label="Token 用量一览" aria-describedby="context-tooltip" aria-expanded="false">
    <span class="token-fire-dot" aria-hidden="true"></span>
    <span id="token-amount">--</span>
    <span id="token-hover-extra" class="sr-only"></span>
  </button>

  <!-- 顶部基本单元 5: 窄屏溢出菜单按钮（下拉箭头，避免与原生 ⋮ 并列混淆） -->
  <button id="badge-overflow" class="ag-unit" type="button" aria-label="更多统计指标" aria-haspopup="menu" aria-expanded="false">
    <svg class="overflow-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4 6.25L8 10.25L12 6.25"></path>
    </svg>
  </button>

  <!-- 四个胶囊共用的悬停信息气泡（标题 — 主值 — 明细） -->
  <div id="context-tooltip" role="tooltip" data-visible="false" data-placement="bottom" data-anchor="context">
    <div id="ctx-tip-title" class="ctx-tip-title">上下文窗口</div>
    <div id="ctx-tip-pct" class="ctx-tip-pct">读取中…</div>
    <div id="ctx-tip-detail" class="ctx-tip-detail"></div>
  </div>

  <!-- 窄屏溢出菜单 -->
  <div id="overflow-menu" hidden role="menu" aria-label="更多统计快捷菜单">
    <button id="overflow-speed-btn" class="overflow-item" type="button" role="menuitem">
      <span class="overflow-item-label"><span>输出速度</span></span>
      <span id="overflow-speed-val" class="overflow-item-val">-- tok/s</span>
    </button>
    <button id="overflow-quota-btn" class="overflow-item" type="button" role="menuitem" hidden>
      <span class="overflow-item-label"><span id="overflow-quota-lbl">订阅配额</span></span>
      <span id="overflow-quota-val" class="overflow-item-val">--</span>
    </button>
    <button id="overflow-tokens-btn" class="overflow-item" type="button" role="menuitem">
      <span class="overflow-item-label"><span class="token-fire-dot"></span><span>Token 用量一览</span></span>
      <span id="overflow-tokens-val" class="overflow-item-val">--</span>
    </button>
  </div>

  <!-- 弹出式面板 1: 当前会话上下文、速度与费用 (#panel, 450px) -->
  <section id="panel" class="ag-panel" hidden aria-label="会话与上下文详情">
    <div class="panel-header-bar">
      <div class="panel-title">
        <h3 class="panel-title-text">当前会话上下文</h3><span id="v" class="sr-only">v${METER_VERSION}</span>
      </div>
      <div class="panel-header-actions">
        <button id="panel-open-quota-btn" class="panel-icon-btn" type="button" hidden title="查看订阅配额或 API Key 余额设置">配额</button>
        <button id="theme-toggle" class="panel-icon-btn" type="button" aria-label="切换浅色/深色主题" title="当前：跟随宿主（点击切换：浅色 / 深色 / 自动）">自动</button>
        <button id="close" class="panel-icon-btn panel-close-btn" type="button" aria-label="收起详情"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg></button>
      </div>
    </div>

    <div id="view-context">
      <!-- 分区 1: 上下文容量与活动构成微条 -->
      <div id="key-summary" class="sec">
        <div class="key-header"><span class="key-title">上下文容量</span><span id="key-badge" class="key-pill pill-muted">读取中</span></div>
        <div class="key-bar-track"><div id="key-bar-fill" class="key-bar-fill"></div></div>
        <div id="ctx-breakdown" class="ctx-breakdown">
          <div id="ctx-breakdown-bar" class="ctx-breakdown-bar" aria-label="活动上下文构成比例">
            <span id="bd-seg-tools" class="bd-seg" style="width:0%"></span>
            <span id="bd-seg-system" class="bd-seg" style="width:0%"></span>
            <span id="bd-seg-user" class="bd-seg" style="width:0%"></span>
            <span id="bd-seg-assistant" class="bd-seg" style="width:0%"></span>
            <span id="bd-seg-thinking" class="bd-seg" style="width:0%"></span>
            <span id="bd-seg-attachments" class="bd-seg" style="width:0%"></span>
          </div>
          <div class="ctx-breakdown-meta">
            <span id="ctx-breakdown-text" class="ctx-breakdown-text">构成：扫描中…</span>
            <span class="ctx-meta-right">
              <span id="ctx-compact-note" class="ctx-compact-note" hidden></span>
              <span id="ctx-cache-hit" class="ctx-cache-hit">缓存命中 —</span>
            </span>
          </div>
        </div>
        <div class="key-stats">
          <div class="key-stat"><div class="key-stat-label">当前已用</div><div id="key-used" class="key-stat-val">—</div></div>
          <div class="key-stat"><div class="key-stat-label">预算上限</div><div id="key-limit" class="key-stat-val">—</div></div>
          <div class="key-stat"><div class="key-stat-label">剩余可用</div><div id="key-remaining" class="key-stat-val">—</div></div>
        </div>
        <div id="key-takeaway" class="key-takeaway" data-quiet="true"></div>
      </div>

      <!-- 分区 2: 输出速度与延迟 -->
      <div id="speed-summary" class="sec">
        <div class="key-header">
          <span id="speed-title" class="key-title">生成速度与延迟</span>
          <span id="speed-badge" class="key-pill pill-muted">待生成</span>
        </div>
        <div class="key-stats cols-4">
          <div class="key-stat"><div class="key-stat-label">输出速度</div><div id="speed-val" class="key-stat-val">—</div></div>
          <div class="key-stat"><div class="key-stat-label">生成耗时</div><div id="speed-duration" class="key-stat-val">—</div></div>
          <div class="key-stat"><div class="key-stat-label">首字延迟</div><div id="speed-ttft" class="key-stat-val">—</div></div>
          <div class="key-stat"><div class="key-stat-label">本次输出</div><div id="speed-tokens" class="key-stat-val">—</div></div>
        </div>
        <div id="speed-takeaway" class="key-takeaway" data-quiet="true" hidden></div>
      </div>

      <!-- 分区 3: 本会话 API 等值（含子代理汇总，无子代理时静默） -->
      <div id="session-cost-summary" class="sec">
        <div class="key-header">
          <span class="key-title">本会话 API 等值</span>
          <button id="ctx-pricing-mode-btn" class="key-pill pill-muted" type="button" data-mode="actual" title="点击切换计价口径：发生日官方优惠实价 ⇄ 标准零售原价">优惠期实价</button>
        </div>
        <div class="key-stats">
          <div class="key-stat"><div class="key-stat-label">会话累计</div><div id="sess-cost-total" class="key-stat-val accent">—</div></div>
          <div class="key-stat"><div class="key-stat-label">最近一轮</div><div id="sess-cost-last" class="key-stat-val">—</div></div>
          <div class="key-stat"><div class="key-stat-label">缓存已省</div><div id="sess-cost-saved" class="key-stat-val">—</div></div>
        </div>
        <div class="sess-cost-meta">
          <span id="sess-cost-meta-left" class="sess-cost-meta-left"></span>
          <span id="sess-cost-meta-right" class="sess-cost-meta-right"></span>
        </div>
        <div id="sess-tree" class="sess-tree" hidden>
          <span id="sess-tree-left" class="sess-tree-left"></span>
          <span id="sess-tree-right" class="sess-tree-right"></span>
        </div>
      </div>

      <!-- 折叠区: 会话构成与诊断明细（细线行） -->
      <div class="tech-drawer">
        <button id="btn-toggle-details" class="drawer-trigger" aria-expanded="false" aria-controls="drawer-body" type="button">
          <span>会话构成与诊断明细</span>
          <span class="drawer-arrow"><span id="drawer-arrow">展开</span><svg class="drawer-chevron" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3.75L5 6.75L8 3.75"/></svg></span>
        </button>
        <div id="drawer-body" class="drawer-body" style="display:none;">
          <div class="detail-meta-bar">
            <p id="model"></p>
            <div class="detail-meta-right">
              <p id="updated"></p>
              <button id="refresh" type="button">重新扫描</button>
            </div>
          </div>
          <p id="status" data-tone="info">正在核对请求和附件…</p>
          <dl class="detail-rows">
            <div class="detail-row"><dt>请求状态</dt><dd id="request-status">—</dd></div>
            <div class="detail-row"><dt>服务端实际</dt><dd id="actual">—</dd></div>
            <div class="detail-row"><dt>客户端估算</dt><dd id="estimate">—</dd></div>
            <div class="detail-row"><dt>归档步数</dt><dd id="steps">—</dd></div>
          </dl>
          <dl class="sr-only"><dt>客户端预算字段</dt><dd id="budget">—</dd><dt>该次报错的服务端限制</dt><dd id="service-limit">—</dd><dt>相对客户端预算</dt><dd id="percent">—</dd></dl>

          <div class="detail-sec-hdr">
            <h4>会话归档构成（含已压缩历史 · 本地估算）</h4>
            <span id="session-total" class="detail-sec-total">扫描中…</span>
          </div>
          <dl class="detail-rows">
            <div class="detail-row"><dt>工具调用</dt><dd id="tools">—</dd></div>
            <div class="detail-row"><dt>系统与定义</dt><dd id="system">—</dd></div>
            <div class="detail-row"><dt>用户消息</dt><dd id="user">—</dd></div>
            <div class="detail-row"><dt>模型回复</dt><dd id="assistant">—</dd></div>
            <div class="detail-row"><dt>思考内容</dt><dd id="thinking">—</dd></div>
            <div class="detail-row"><dt>附件文本</dt><dd id="attachment-total">—</dd></div>
            <div class="detail-row"><dt>压缩摘要</dt><dd id="summaries">—</dd></div>
            <div class="detail-row"><dt>读取字符</dt><dd id="characters">—</dd></div>
          </dl>

          <div class="detail-sec-hdr">
            <h4>附件审计</h4>
          </div>
          <p id="coverage"></p>
          <div id="files"></div>
          <p id="note" class="sr-only">会话累计包括可读取的全部归档历史；已压缩内容仍计入累计。</p>
        </div>
      </div>
    </div>
  </section>

  <!-- 弹出式面板 3: 订阅配额 / API Key 余额定锚轻量浮层 (#panel-quota, 372px) -->
  <section id="panel-quota" class="ag-panel" hidden aria-label="订阅配额与 API Key 余额">
    <div class="panel-header-bar">
      <div class="panel-title">
        <h3 id="panel-quota-title" class="panel-title-text">订阅配额水位</h3>
        <span id="panel-quota-pill" class="key-pill pill-muted" hidden></span>
      </div>
      <div class="panel-header-actions">
        <button id="quota-refresh-btn" class="panel-icon-btn" type="button" title="从宿主刷新最新配额状态">刷新</button>
        <button id="close-quota" class="panel-icon-btn panel-close-btn" type="button" aria-label="收起配额详情"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg></button>
      </div>
    </div>

    <div id="ak-restart-banner" class="kv-restart-bar" hidden>
      <span id="ak-restart-msg" class="kv-restart-msg">通道已变更，重启后生效</span>
      <button id="ak-relaunch-btn" class="ak-btn-primary kv-relaunch-btn" type="button">立即重启</button>
    </div>

    <div id="quota-view-sub">
      <div id="quota-groups-list"></div>
    </div>

    <div id="quota-view-team" hidden>
      <div id="tm-quota-group" class="q-group" style="border-bottom:1px solid var(--ag-hairline);padding-bottom:9px;margin-bottom:9px">
        <div class="q-group-hdr">
          <span class="q-group-name"><span class="q-active-dot" title="当前活动模型池"></span><span id="tm-group-title">Gemini Models</span></span>
        </div>
        <div class="q-bucket">
          <div class="q-bucket-top">
            <span id="tm-bucket-lbl" class="q-bucket-lbl">7 天周配额</span>
            <span id="tm-bucket-pct" class="q-bucket-pct" data-tone="normal">100% 剩余</span>
          </div>
          <div class="q-bar-track">
            <div id="tm-bar-fill" class="q-bar-fill" data-tone="normal" style="width:100%"></div>
          </div>
        </div>
      </div>
      <div id="tm-stats-wrap" class="key-stats">
        <div class="key-stat">
          <div class="key-stat-label">剩余额度</div>
          <div id="tm-stat-rem" class="key-stat-val">—</div>
        </div>
        <div class="key-stat">
          <div id="tm-stat-spent-lbl" class="key-stat-label">本轮已用</div>
          <div id="tm-stat-spent" class="key-stat-val">$0.00</div>
        </div>
        <div class="key-stat">
          <div class="key-stat-label">周基准池</div>
          <div id="tm-stat-cap" class="key-stat-val">$600</div>
        </div>
      </div>
      <div id="tm-breakdown-meta" class="ak-meta">按组织域名独立建槽，滚动统计近 7 天本机团队 Gemini 调用。</div>
      <div id="tm-exhausted-bar" class="tm-exhausted-bar" hidden></div>
      <div class="tm-weight-row">
        <span class="ak-lbl">Carbon 池权重</span>
        <div id="tm-weight-group" class="tm-seg-group" role="group" aria-label="Carbon 配额池折算权重">
          <button id="tm-weight-1" type="button" class="tm-seg-btn" data-tm-weight="1" data-active="true">1× 实测默认</button>
          <button id="tm-weight-3" type="button" class="tm-seg-btn" data-tm-weight="3" data-active="false">3× 保守折算</button>
        </div>
      </div>
      <div class="ak-form">
        <label class="ak-field" for="tm-input-cap">
          <span class="ak-lbl">周基准池 ($, 留空仅计已用)</span>
          <input id="tm-input-cap" class="ak-input" type="number" step="10" min="1" placeholder="默认 600 (5席×120)" />
        </label>
        <label class="ak-field" for="tm-input-warn-pct">
          <span class="ak-lbl">低水位预警 (%)</span>
          <input id="tm-input-warn-pct" class="ak-input" type="number" step="1" min="1" max="95" placeholder="默认 20" />
        </label>
      </div>
      <div class="ak-actions">
        <div class="ak-actions-left">
          <button id="tm-reset-cycle-btn" class="ak-btn-ghost" type="button" title="将当前时刻之前的团队用量归零，重新起算新周期">重置本轮</button>
          <button id="tm-hide-btn" class="ak-btn-ghost" type="button" title="在顶栏隐藏此胶囊；后续可在「Token 用量一览」右上角重新唤出">顶栏隐藏</button>
        </div>
        <button id="tm-save-btn" class="ak-btn-primary" type="button">保存设置</button>
      </div>
    </div>

    <div id="quota-view-apikey" hidden>
      <div id="ak-stats-wrap" class="key-stats" hidden>
        <div class="key-stat">
          <div class="key-stat-label">预估剩余</div>
          <div id="ak-stat-rem" class="key-stat-val">—</div>
        </div>
        <div class="key-stat">
          <div class="key-stat-label">校准后已扣</div>
          <div id="ak-stat-spent" class="key-stat-val">$0.00</div>
        </div>
        <div class="key-stat">
          <div class="key-stat-label">校准基准</div>
          <div id="ak-stat-anchor" class="key-stat-val">—</div>
        </div>
      </div>
      <div id="ak-calib-meta" class="ak-meta">按当前 API Key 尾号独立分槽，按唯一轮次仅计 Gemini 模型实付价实时倒扣。</div>
      <div class="ak-form">
        <label class="ak-field" for="ak-input-balance">
          <span class="ak-lbl">当前基准余额 ($)</span>
          <input id="ak-input-balance" class="ak-input" type="number" step="0.01" placeholder="如 97.08" />
        </label>
        <label class="ak-field" for="ak-input-warn">
          <span class="ak-lbl">低额预警线 ($)</span>
          <input id="ak-input-warn" class="ak-input" type="number" step="0.5" min="0" placeholder="默认 15" />
        </label>
      </div>
      <div class="ak-actions">
        <div class="ak-actions-left">
          <button id="ak-clear-btn" class="ak-btn-ghost" type="button">清空基准</button>
          <button id="ak-hide-btn" class="ak-btn-ghost" type="button" title="在顶栏隐藏此胶囊；后续可在「Token 用量一览」右上角重新唤出">顶栏隐藏</button>
        </div>
        <button id="ak-save-btn" class="ak-btn-primary" type="button">保存定锚</button>
      </div>
    </div>

    <div id="quota-channel-sec" class="kv-sec" hidden>
      <div class="kv-hdr">
        <span class="kv-title">账号与通道余量</span>
        <button id="kv-toggle-add-btn" class="kv-link-btn" type="button">+ 添加 Key</button>
      </div>
      <div id="kv-list" class="kv-list"></div>
      <div id="kv-add-form" class="kv-add-form" hidden>
        <div class="kv-key-row">
          <input id="kv-input-key" class="ak-input kv-key-input" type="password" autocomplete="off" spellcheck="false" placeholder="Ctrl+V 粘贴 Gemini API Key" />
          <button id="kv-paste-btn" class="ak-btn-ghost kv-paste-btn" type="button" title="粘贴剪贴板中的 API Key">粘贴</button>
        </div>
        <div class="kv-sub-grid">
          <input id="kv-input-label" class="ak-input" type="text" maxlength="32" placeholder="备注（如 GDP 赠金）" />
          <input id="kv-input-balance" class="ak-input" type="number" step="0.01" placeholder="初始余额 $（可选）" />
        </div>
        <div id="kv-add-msg" class="kv-msg" hidden></div>
        <div class="kv-add-actions">
          <button id="kv-add-cancel-btn" class="ak-btn-ghost" type="button">取消</button>
          <div class="kv-add-actions-right">
            <button id="kv-add-save-btn" class="ak-btn-ghost" type="button">仅保存</button>
            <button id="kv-add-activate-btn" class="ak-btn-primary" type="button">保存并启用</button>
          </div>
        </div>
        <div class="kv-sec-note">系统 DPAPI / Keychain 本地加密托管，仅用于切换本机官方配置</div>
      </div>
      <div id="kv-status-msg" class="kv-msg" hidden></div>
    </div>
  </section>

  <!-- 弹出式面板 2: Token 用量一览 (#panel-tokens, 730px) -->
  <section id="panel-tokens" class="ag-panel" hidden aria-label="Token 用量一览">
    <div class="panel-header-bar">
      <div class="panel-title panel-title-tokens">
        <h3 id="panel-tokens-title" class="panel-title-text">Token 用量一览</h3>
      </div>
      <div class="panel-header-actions">
        <button id="apikey-ledger-reopen" class="pricing-mode-pill" type="button" hidden title="打开 API Key 余额定锚与顶栏显示设置">KEY 余额</button>
        <button id="pricing-mode-toggle" class="pricing-mode-pill" type="button" data-mode="actual" title="点击切换 API 等值计价口径：发生日官方优惠实价 ⇄ 标准零售原价">优惠期实价</button>
        <button id="theme-toggle-tokens" class="panel-icon-btn" type="button" aria-label="切换浅色/深色主题" title="当前：跟随宿主（点击切换：浅色 / 深色 / 自动）">自动</button>
        <button id="close-tokens" class="panel-icon-btn panel-close-btn" type="button" aria-label="收起详情"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg></button>
      </div>
    </div>

    <div id="view-tokens">
      <div class="token-stat-cards">
        <div class="t-card">
          <div class="t-card-lbl"><span>全量累计</span><span id="t-total-cost" class="t-card-cost">—</span></div>
          <div class="t-card-val" id="t-total-val">--</div>
          <div class="t-card-sub" id="t-total-sub"></div>
        </div>
        <div class="t-card">
          <div class="t-card-lbl"><span>今日使用</span><span id="t-today-cost" class="t-card-cost">—</span></div>
          <div class="t-card-val" id="t-today-val">--</div>
          <div class="t-card-sub" id="t-today-sub"></div>
        </div>
        <div class="t-card">
          <div class="t-card-lbl"><span>本月使用</span><span id="t-month-cost" class="t-card-cost">—</span></div>
          <div class="t-card-val" id="t-month-val">--</div>
          <div class="t-card-sub" id="t-month-sub"></div>
        </div>
        <div class="t-card">
          <div class="t-card-lbl"><span id="t-year-lbl">年度使用</span><span id="t-year-cost" class="t-card-cost">—</span></div>
          <div class="t-card-val" id="t-year-val">--</div>
          <div class="t-card-sub" id="t-year-sub"></div>
        </div>
      </div>

      <div class="heatmap-section">
        <div class="heat-header">
          <div class="heat-header-left">
            <div class="heat-title">Token 活动</div>
            <span id="first-use-badge" class="first-use-badge">首次使用：--</span>
            <div class="heat-win-nav">
              <button id="h-page-prev" class="heat-nav-btn" type="button" title="查看更早的窗口" aria-label="查看更早的窗口" disabled>‹</button>
              <span id="h-win-range">--</span>
              <button id="h-page-next" class="heat-nav-btn" type="button" title="查看更新的窗口" aria-label="查看更新的窗口" disabled>›</button>
            </div>
          </div>
          <div class="heat-tabs" id="h-tabs-wrap" role="tablist" aria-label="Token 活动视图">
            <div class="heat-tab-thumb" id="h-tab-thumb"></div>
            <button class="heat-tab-btn active" id="h-tab-daily" type="button" role="tab" aria-selected="true" tabindex="0">每天</button>
            <button class="heat-tab-btn" id="h-tab-weekly" type="button" role="tab" aria-selected="false" tabindex="-1">每周</button>
            <button class="heat-tab-btn" id="h-tab-monthly" type="button" role="tab" aria-selected="false" tabindex="-1">每月</button>
            <button class="heat-tab-btn" id="h-tab-yearly" type="button" role="tab" aria-selected="false" tabindex="-1">今年</button>
            <button class="heat-tab-btn" id="h-tab-cum" type="button" role="tab" aria-selected="false" tabindex="-1">累计总量</button>
          </div>
        </div>
        <div class="heat-scroll-box" id="h-scroll-box">
          <div id="h-daily-box">
            <div class="heat-grid-cols" id="h-grid-cols"></div>
            <div class="heat-months" id="h-months"></div>
          </div>
          <div id="h-weekly-box"></div>
          <div id="h-monthly-box"></div>
          <div id="h-yearly-box"></div>
          <div id="h-cum-box">
            <canvas id="h-cum-canvas"></canvas>
          </div>
        </div>

        <div class="heat-ledger">
          <div class="heat-summary-bar" id="h-summary-bar">
            <div class="heat-sum-left">
              <div class="heat-sum-item">
                <span class="heat-sum-label">区间合计</span>
                <span class="heat-sum-val" id="h-sum-tokens">--</span>
              </div>
              <div class="heat-sum-item">
                <span class="heat-sum-label">净消耗 / 缓存</span>
                <span class="heat-sum-val" id="h-sum-net">--</span>
              </div>
              <div class="heat-sum-item">
                <span class="heat-sum-label">活跃日均</span>
                <span class="heat-sum-val" id="h-sum-active-avg">--</span>
              </div>
            </div>
            <div class="heat-sum-item heat-sum-cost" id="h-sum-cost-wrap" role="button" tabindex="0" title="按真实模型单价与 >200K 分档折算的官方 API 等值（点击切换：优惠期实价 / 标准零售价）">
              <span class="heat-sum-label" id="h-sum-cost-lbl">API 等值</span>
              <span class="heat-sum-val" id="h-sum-cost">--</span>
            </div>
          </div>
          <div class="cost-breakdown-strip" id="h-cost-breakdown">
            <div class="cost-model-bar" id="cost-model-bar" aria-label="模型等值费用构成比例"></div>
            <div class="cost-meta-row">
              <span class="cost-model-legend" id="cost-model-legend">构成：—</span>
              <span class="cost-io-savings" id="cost-io-savings">
                <span id="cost-io-text">输入 $0.00 · 输出 $0.00 · 缓存 $0.00</span>
                <span id="cost-saved-pill" class="cost-saved-hl">缓存省 $0.00</span>
              </span>
            </div>
          </div>
        </div>

        <div class="heat-footer-bar">
          <div class="heat-inline-presets" id="heat-inline-presets" role="group" aria-label="热力图配色主题">
            <button class="heat-mini-preset" type="button" data-heat-preset="terracotta" data-active="true" title="暖陶（默认）" aria-label="暖陶配色"><i class="heat-mini-dot" style="background:#d97757"></i></button>
            <button class="heat-mini-preset" type="button" data-heat-preset="mono" data-active="false" title="石墨" aria-label="石墨配色"><i class="heat-mini-dot" style="background:#9494a1"></i></button>
            <button class="heat-mini-preset" type="button" data-heat-preset="green" data-active="false" title="森绿" aria-label="森绿配色"><i class="heat-mini-dot" style="background:#22c55e"></i></button>
            <button class="heat-mini-preset" type="button" data-heat-preset="blue" data-active="false" title="靛蓝" aria-label="靛蓝配色"><i class="heat-mini-dot" style="background:#3b82f6"></i></button>
          </div>
          <div id="heat-legend-scale" class="heat-legend-scale">
            <span>少</span>
            <button id="heat-leg-0" class="heat-leg-swatch" type="button" data-color-slot="heatLvl0" data-color-label="色阶第 1 档（少/无用量）" title="第 1 档（少/无用量）· 点击单独调色"></button>
            <button id="heat-leg-1" class="heat-leg-swatch" type="button" data-color-slot="heatLvl1" data-color-label="色阶第 2 档（低用量）" title="第 2 档（低用量）· 点击单独调色"></button>
            <button id="heat-leg-2" class="heat-leg-swatch" type="button" data-color-slot="heatLvl2" data-color-label="色阶第 3 档（中等用量）" title="第 3 档（中等用量）· 点击单独调色"></button>
            <button id="heat-leg-3" class="heat-leg-swatch" type="button" data-color-slot="heatLvl3" data-color-label="色阶第 4 档（高用量）" title="第 4 档（高用量）· 点击单独调色"></button>
            <button id="heat-leg-4" class="heat-leg-swatch" type="button" data-color-slot="heatLvl4" data-color-label="色阶第 5 档（多/峰值用量）" title="第 5 档（多/峰值用量）· 点击单独调色"></button>
            <span>多</span>
          </div>
        </div>
      </div>

      <!-- 主会话排行（子代理 / swarm / btw 归并到主会话；无数据时隐藏） -->
      <div id="top-sessions" class="top-sessions" hidden>
        <div class="ts-header">
          <span class="ts-title-h">高消耗主会话</span>
          <span id="top-sessions-meta" class="ts-meta"></span>
        </div>
        <div id="top-sessions-list" class="ts-list"></div>
        <button id="top-sessions-more" class="ts-more" type="button" aria-expanded="false" hidden>展开全部</button>
      </div>
    </div>
  </section>

  <!-- 自定义颜色选取器面板（替换系统原生取色器） -->
  <div id="color-picker-popover" hidden role="dialog" aria-label="颜色选取器">
    <div class="cp-header">
      <div class="cp-title">
        <span>颜色选取器</span>
        <span id="cp-target-name" class="cp-target-lbl"></span>
      </div>
      <button id="cp-close" class="panel-icon-btn panel-close-btn" type="button" aria-label="关闭颜色选取器"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg></button>
    </div>
    <div class="cp-toolbar">
      <button id="cp-eyedropper" class="cp-eyedropper-btn" type="button" title="从屏幕吸取颜色">取色</button>
      <div class="cp-presets" id="cp-presets">
        <button class="cp-preset-dot" type="button" data-cp-hex="#d97757" style="background:#d97757" title="#D97757"></button>
        <button class="cp-preset-dot" type="button" data-cp-hex="#ef4444" style="background:#ef4444" title="#EF4444"></button>
        <button class="cp-preset-dot" type="button" data-cp-hex="#eab308" style="background:#eab308" title="#EAB308"></button>
        <button class="cp-preset-dot" type="button" data-cp-hex="#22c55e" style="background:#22c55e" title="#22C55E"></button>
        <button class="cp-preset-dot" type="button" data-cp-hex="#06b6d4" style="background:#06b6d4" title="#06B6D4"></button>
        <button class="cp-preset-dot" type="button" data-cp-hex="#3b82f6" style="background:#3b82f6" title="#3B82F6"></button>
        <button class="cp-preset-dot" type="button" data-cp-hex="#a855f7" style="background:#a855f7" title="#A855F7"></button>
      </div>
    </div>
    <div class="cp-stage">
      <div id="cp-side-preview" class="cp-side-preview"></div>
      <div id="cp-sv-area" class="cp-sv-area">
        <div id="cp-sv-thumb" class="cp-sv-thumb"></div>
      </div>
    </div>
    <div id="cp-hue-wrap" class="cp-hue-wrap">
      <div id="cp-hue-thumb" class="cp-hue-thumb"></div>
    </div>
    <div class="cp-rows">
      <div class="cp-row">
        <span class="cp-fmt-lbl">HEX</span>
        <input id="cp-input-hex" class="cp-fmt-input" type="text" value="#d97757" spellcheck="false" aria-label="HEX 色值输入" />
        <button id="cp-copy-hex" class="cp-copy-btn" type="button" title="复制 HEX">复制</button>
      </div>
      <div class="cp-row">
        <span class="cp-fmt-lbl">RGB</span>
        <input id="cp-input-rgb" class="cp-fmt-input" type="text" value="rgb(217, 119, 87)" spellcheck="false" aria-label="RGB 色值输入" />
        <button id="cp-copy-rgb" class="cp-copy-btn" type="button" title="复制 RGB">复制</button>
      </div>
      <div class="cp-row">
        <span class="cp-fmt-lbl">HSL</span>
        <input id="cp-input-hsl" class="cp-fmt-input" type="text" value="hsl(15, 63%, 60%)" spellcheck="false" aria-label="HSL 色值输入" />
        <button id="cp-copy-hsl" class="cp-copy-btn" type="button" title="复制 HSL">复制</button>
      </div>
    </div>
    <div class="cp-footer">
      <span id="cp-status-msg" class="cp-status">支持直接输入或粘贴 HEX 色值</span>
      <button id="cp-reset-slot" class="color-reset-btn" type="button">跟随主题</button>
    </div>
  </div>

  <!-- 热力图统一浮层（5 个视图共用） -->
  <div class="heat-popover" id="heat-pop" role="tooltip">
    <div class="pop-date" id="heat-pop-date"></div>
    <div class="pop-head"><div class="pop-val" id="heat-pop-val"></div><div class="pop-cost" id="heat-pop-cost"></div></div>
    <div class="pop-det" id="heat-pop-det"></div>
    <div class="pop-note" id="heat-pop-note" style="display:none"></div>
    <div class="pop-model" id="heat-pop-model" style="display:none"></div>
  </div>`;

  (document.body || document.documentElement).appendChild(host);
  const el = id => shadow.getElementById(id);
  const fmt = v => v == null ? '—' : Math.round(v).toLocaleString('en-US');
  const short = v => {
    if (v == null) return '—';
    if (v >= 1e9) return `${parseFloat((v / 1e9).toFixed(2))}B`;
    if (v >= 1e6) return `${parseFloat((v / 1e6).toFixed(2))}M`;
    if (v >= 1000) return `${parseFloat((v / 1000).toFixed(1))}K`;
    return fmt(v);
  };
  const fmtUSD = (val, opts = {}) => {
    const n = Math.max(0, Number(val) || 0);
    if (n <= 0) return '$0.00';
    if (opts.precise && n < 0.01) {
      return n < 0.0005 ? '<$0.001' : `$${n.toFixed(3)}`;
    }
    if (n < 0.01) return `$${n.toFixed(3)}`;
    if (n >= 1000) {
      const digits = n >= 10000 ? 0 : 2;
      return `$${n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
    }
    return `$${n.toFixed(2)}`;
  };
  // 悬停信息气泡专用紧凑计数格式（如 37k、475k、1.05M）
  const fmtBubbleToken = v => {
    if (v == null) return '未知';
    if (v >= 1e9) return `${parseFloat((v / 1e9).toFixed(2))}B`;
    if (v >= 1e6) return `${parseFloat((v / 1e6).toFixed(2))}M`;
    if (v >= 1000) {
      const k = v / 1000;
      return k >= 10 ? `${Math.round(k)}k` : `${parseFloat(k.toFixed(1))}k`;
    }
    return String(Math.round(v));
  };
  const range = value => value ? `≈ ${short(value.low)}–${short(value.high)}` : '—';
  const token = value => value == null ? '未提供' : `${fmt(value)} tokens`;
  const state = {
    route: null, routeEnteredAt: 0, count: 0, latest: null, requestAt: 0, requestError: '',
    requestBusy: false, requestNext: 0, scanBusy: false, scanNext: 0,
    scanError: '', scan: null, sessionSteps: new Map(), sessionCheckpointSteps: new Map(),
    seenCheckpointRids: new Set(), checkpointBaselineReady: false, rewindPrunedStepIdx: null, rewindEpoch: 0,
    generation: 0, controllers: new Set(),
    disposed: false, layoutMode: 'wide', tooltipOpen: false
  };
  const route = () => location.pathname.match(/^\/c\/([a-f\d-]{36})(?:\/|$)/i)?.[1] || null;
  let activeHeatView = 'daily';
  let heatPageOffset = 0;
  let heatMonthOffset = 0;
  let heatYearOffset = 0;
  let pricingMode = 'actual';
  // 第 4 张统计卡：使用未满一年（年度 == 全量）时改为「活跃日均」，避免两张卡显示同一数字
  let tokenCardMode = 'year';
  try {
    const savedPricing = typeof localStorage !== 'undefined' && localStorage.getItem('ag_pricing_mode');
    if (savedPricing === 'standard' || savedPricing === 'actual') pricingMode = savedPricing;
  } catch {}

  // =========================================================================
  // 模块 1: 0 级主题跟随、面板与菜单统一背景色、热力图 5 档色阶与自定义颜色选取器
  // =========================================================================
  const COLOR_SLOTS = {
    panelBg: '--ag-custom-panel-bg',
    ringUsed: '--ag-custom-ring-used',
    ringTrack: '--ag-custom-ring-track',
    contextText: '--ag-custom-context-text',
    speedText: '--ag-custom-speed',
    tokenTotal: '--ag-custom-token-total',
    tokenAccent: '--ag-custom-token-accent',
    heatLow: '--ag-custom-heat-low',
    heatHigh: '--ag-custom-heat-high',
    heatLvl0: '--ag-custom-heat-lvl-0',
    heatLvl1: '--ag-custom-heat-lvl-1',
    heatLvl2: '--ag-custom-heat-lvl-2',
    heatLvl3: '--ag-custom-heat-lvl-3',
    heatLvl4: '--ag-custom-heat-lvl-4'
  };
  const COLOR_STORAGE_KEY = 'ag_custom_colors_v1';
  const HEAT_PRESET_STORAGE_KEY = 'ag_heat_preset_v2';
  const customColors = {
    panelBg: '',
    ringUsed: '',
    ringTrack: '',
    contextText: '',
    speedText: '',
    tokenTotal: '',
    tokenAccent: '',
    heatLow: '',
    heatHigh: '',
    heatLvl0: '',
    heatLvl1: '',
    heatLvl2: '',
    heatLvl3: '',
    heatLvl4: ''
  };
  let heatPreset = 'terracotta';

  const HEAT_PRESETS = {
    terracotta: {
      dark: ['#262523', '#543225', '#8a4832', '#b85c3e', '#d97757'],
      light: ['#ececee', '#f3d5c8', '#e6a88e', '#d97757', '#a64b2a']
    },
    mono: {
      dark: ['#262629', '#3f3f46', '#63636e', '#9494a1', '#d4d4dc'],
      light: ['#e4e4e7', '#d1d1d6', '#a1a1aa', '#63636e', '#27272a']
    },
    purple: {
      dark: ['#27272a', '#3f1e6b', '#652ab7', '#9053f8', '#c084fc'],
      light: ['#e4e4e7', '#e9d5ff', '#c084fc', '#9333ea', '#6b21a8']
    },
    yellow: {
      dark: ['#27272a', '#713f12', '#a16207', '#eab308', '#fde047'],
      light: ['#e4e4e7', '#fef08a', '#facc15', '#ca8a04', '#854d0e']
    },
    green: {
      dark: ['#27272a', '#14532d', '#15803d', '#22c55e', '#86efac'],
      light: ['#e4e4e7', '#bbf7d0', '#4ade80', '#16a34a', '#14532d']
    },
    blue: {
      dark: ['#27272a', '#1e3a8a', '#1d4ed8', '#3b82f6', '#93c5fd'],
      light: ['#e4e4e7', '#bfdbfe', '#60a5fa', '#2563eb', '#1e3a8a']
    },
    red: {
      dark: ['#27272a', '#7f1d1d', '#b91c1c', '#ef4444', '#fca5a5'],
      light: ['#e4e4e7', '#fecaca', '#f87171', '#dc2626', '#7f1d1d']
    }
  };

  try {
    const rawColors = typeof localStorage !== 'undefined' && localStorage.getItem(COLOR_STORAGE_KEY);
    if (rawColors) {
      const parsed = JSON.parse(rawColors);
      for (const k of Object.keys(COLOR_SLOTS)) {
        if (typeof parsed?.[k] === 'string') customColors[k] = parsed[k];
      }
      if (parsed?.heatPresetSchema >= 2 && typeof parsed?.heatPreset === 'string' && HEAT_PRESETS[parsed.heatPreset]) {
        heatPreset = parsed.heatPreset;
      }
    }
    const savedPreset = typeof localStorage !== 'undefined' && localStorage.getItem(HEAT_PRESET_STORAGE_KEY);
    if (savedPreset && HEAT_PRESETS[savedPreset]) heatPreset = savedPreset;
  } catch {}

  function saveCustomColors() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(COLOR_STORAGE_KEY, JSON.stringify({ ...customColors, heatPreset, heatPresetSchema: 2 }));
        localStorage.setItem(HEAT_PRESET_STORAGE_KEY, heatPreset);
      }
    } catch {}
  }

  // 色彩空间转换与格式化工具（HEX <-> RGB <-> HSV <-> HSL）
  function clampNum(n, min, max) {
    return Math.min(max, Math.max(min, Number.isFinite(n) ? n : min));
  }

  function rgbToHex(r, g, b) {
    const to2 = v => clampNum(Math.round(v), 0, 255).toString(16).padStart(2, '0');
    return `#${to2(r)}${to2(g)}${to2(b)}`;
  }

  function hexToRgb(hexStr) {
    if (!hexStr || typeof hexStr !== 'string') return null;
    const clean = hexStr.trim().replace(/^#/, '');
    if (!/^[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(clean)) return null;
    const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
    const num = parseInt(full, 16);
    if (Number.isNaN(num)) return null;
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function hslToRgb(h, s, l) {
    const hn = ((Number(h) % 360) + 360) % 360;
    const sn = clampNum(Number(s), 0, 100) / 100;
    const ln = clampNum(Number(l), 0, 100) / 100;
    const c = (1 - Math.abs(2 * ln - 1)) * sn;
    const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
    const m = ln - c / 2;
    let r1 = 0, g1 = 0, b1 = 0;
    if (hn < 60) { r1 = c; g1 = x; }
    else if (hn < 120) { r1 = x; g1 = c; }
    else if (hn < 180) { g1 = c; b1 = x; }
    else if (hn < 240) { g1 = x; b1 = c; }
    else if (hn < 300) { r1 = x; b1 = c; }
    else { r1 = c; b1 = x; }
    return {
      r: Math.round((r1 + m) * 255),
      g: Math.round((g1 + m) * 255),
      b: Math.round((b1 + m) * 255)
    };
  }

  function normalizeHex(input) {
    if (!input || typeof input !== 'string') return null;
    const s = input.trim();
    const direct = hexToRgb(s);
    if (direct) return rgbToHex(direct.r, direct.g, direct.b);
    const mRgb = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (mRgb) return rgbToHex(Number(mRgb[1]), Number(mRgb[2]), Number(mRgb[3]));
    const mHsl = s.match(/hsla?\(\s*([\d.]+)\s*,\s*([\d.]+)%?\s*,\s*([\d.]+)%?/i);
    if (mHsl) {
      const rgb = hslToRgb(Number(mHsl[1]), Number(mHsl[2]), Number(mHsl[3]));
      return rgbToHex(rgb.r, rgb.g, rgb.b);
    }
    return null;
  }

  function rgbToHsv(r, g, b) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
      else if (max === gn) h = ((bn - rn) / d + 2) * 60;
      else h = ((rn - gn) / d + 4) * 60;
    }
    const s = max === 0 ? 0 : (d / max) * 100;
    const v = max * 100;
    return { h: Math.round(h), s: Math.round(s), v: Math.round(v) };
  }

  function hsvToRgb(h, s, v) {
    const hn = ((Number(h) % 360) + 360) % 360;
    const sn = clampNum(Number(s), 0, 100) / 100;
    const vn = clampNum(Number(v), 0, 100) / 100;
    const c = vn * sn;
    const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
    const m = vn - c;
    let r1 = 0, g1 = 0, b1 = 0;
    if (hn < 60) { r1 = c; g1 = x; }
    else if (hn < 120) { r1 = x; g1 = c; }
    else if (hn < 180) { g1 = c; b1 = x; }
    else if (hn < 240) { g1 = x; b1 = c; }
    else if (hn < 300) { r1 = x; b1 = c; }
    else { r1 = c; b1 = x; }
    return {
      r: Math.round((r1 + m) * 255),
      g: Math.round((g1 + m) * 255),
      b: Math.round((b1 + m) * 255)
    };
  }

  function rgbToHsl(r, g, b) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    const d = max - min;
    let h = 0, s = 0;
    if (d !== 0) {
      s = d / (1 - Math.abs(2 * l - 1));
      if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
      else if (max === gn) h = ((bn - rn) / d + 2) * 60;
      else h = ((rn - gn) / d + 4) * 60;
    }
    return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
  }

  function interpolateHex(hexA, hexB, t) {
    const a = hexToRgb(hexA) || { r: 38, g: 37, b: 35 };
    const b = hexToRgb(hexB) || { r: 217, g: 119, b: 87 };
    const ratio = clampNum(t, 0, 1);
    return rgbToHex(
      a.r + (b.r - a.r) * ratio,
      a.g + (b.g - a.g) * ratio,
      a.b + (b.b - a.b) * ratio
    );
  }

  let currentThemeMode = 'auto';
  try {
    currentThemeMode = (typeof localStorage !== 'undefined' && localStorage.getItem('ag_theme_mode')) || 'auto';
  } catch {}

  function parseRgbLuminance(colorStr) {
    if (!colorStr || typeof colorStr !== 'string') return null;
    const rgb = hexToRgb(normalizeHex(colorStr));
    if (rgb) return (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
    return null;
  }

  function getHostZeroLevelBg(isLight) {
    try {
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        const rootEl = document.body || document.documentElement;
        if (rootEl) {
          const cs = window.getComputedStyle(rootEl);
          const raw = cs.getPropertyValue('--background')?.trim() || cs.backgroundColor?.trim();
          const norm = normalizeHex(raw);
          if (norm) return norm;
        }
      }
    } catch {}
    return isLight ? '#ffffff' : '#181818';
  }

  function getSystemTheme() {
    try {
      const body = document.body;
      const doc = document.documentElement;
      if (body?.classList?.contains('theme-light') || body?.classList?.contains('light') || doc?.classList?.contains('light') || body?.classList?.contains('vscode-light')) return 'light';
      if (body?.classList?.contains('theme-dark') || body?.classList?.contains('dark') || doc?.classList?.contains('dark') || body?.classList?.contains('vscode-dark')) return 'dark';
      if (doc?.style?.colorScheme === 'light') return 'light';
      if (doc?.style?.colorScheme === 'dark') return 'dark';
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function' && (body || doc)) {
        const cs = window.getComputedStyle(body || doc);
        const bgVar = cs.getPropertyValue('--background') || cs.backgroundColor;
        const lum = parseRgbLuminance(bgVar);
        if (lum != null) return lum > 0.55 ? 'light' : 'dark';
      }
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        if (window.matchMedia('(prefers-color-scheme: light)').matches) return 'light';
      }
    } catch {}
    return 'dark';
  }

  function resolveTheme() {
    if (currentThemeMode === 'light') return 'light';
    if (currentThemeMode === 'dark') return 'dark';
    return getSystemTheme();
  }

  function getPresetHeatmapScale() {
    const isLight = resolveTheme() === 'light';
    const presetObj = HEAT_PRESETS[heatPreset] || HEAT_PRESETS.terracotta;
    return (isLight ? presetObj.light : presetObj.dark).slice();
  }

  function getBaseHeatmapScale() {
    const base = getPresetHeatmapScale();
    const lowCustom = normalizeHex(customColors.heatLow);
    const highCustom = normalizeHex(customColors.heatHigh);
    if (lowCustom || highCustom) {
      const c0 = lowCustom || base[0];
      const c4 = highCustom || base[4];
      return [
        c0,
        interpolateHex(c0, c4, 0.25),
        interpolateHex(c0, c4, 0.5),
        interpolateHex(c0, c4, 0.75),
        c4
      ];
    }
    return base;
  }

  function getEffectiveHeatmapScale() {
    const scale = getBaseHeatmapScale();
    for (let i = 0; i < 5; i++) {
      const lvlCustom = normalizeHex(customColors[`heatLvl${i}`]);
      if (lvlCustom) scale[i] = lvlCustom;
    }
    return scale;
  }

  function getDefaultSlotColor(slotKey) {
    const isLight = resolveTheme() === 'light';
    const presetScale = getPresetHeatmapScale();
    const baseScale = getBaseHeatmapScale();
    switch (slotKey) {
      case 'panelBg': return getHostZeroLevelBg(isLight);
      case 'ringUsed': return isLight ? '#18181b' : '#e6e6eb';
      case 'ringTrack': return isLight ? '#b8b8c2' : '#52525b';
      case 'contextText': return isLight ? '#18181b' : '#ececef';
      case 'speedText': return isLight ? '#0284c7' : '#38bdf8';
      case 'tokenTotal': return isLight ? '#c6613f' : '#d97757';
      case 'tokenAccent': return isLight ? '#c6613f' : '#d97757';
      case 'heatLow': return presetScale[0];
      case 'heatHigh': return presetScale[4];
      case 'heatLvl0': return baseScale[0];
      case 'heatLvl1': return baseScale[1];
      case 'heatLvl2': return baseScale[2];
      case 'heatLvl3': return baseScale[3];
      case 'heatLvl4': return baseScale[4];
      default: return '#d97757';
    }
  }

  function getEffectiveSlotColor(slotKey) {
    return normalizeHex(customColors[slotKey]) || getDefaultSlotColor(slotKey);
  }

  function applyHeatmapPalette() {
    const scale = getEffectiveHeatmapScale();
    for (let i = 0; i < 5; i++) {
      host.style.setProperty(`--ag-heat-lvl-${i}`, scale[i]);
      const legEl = el(`heat-leg-${i}`);
      if (legEl) {
        legEl.style.background = scale[i];
        legEl.style.setProperty('--swatch-color', scale[i]);
        legEl.setAttribute('data-custom', String(Boolean(customColors[`heatLvl${i}`])));
      }
    }
    const hasCustomHeat = Boolean(
      customColors.heatLow || customColors.heatHigh ||
      customColors.heatLvl0 || customColors.heatLvl1 || customColors.heatLvl2 || customColors.heatLvl3 || customColors.heatLvl4
    );
    try {
      for (const groupId of ['heat-preset-group', 'heat-inline-presets']) {
        const group = el(groupId);
        if (group?.querySelectorAll) {
          const btns = group.querySelectorAll('[data-heat-preset]');
          for (const btn of btns) {
            const pName = btn.getAttribute('data-heat-preset');
            btn.setAttribute('data-active', String(!hasCustomHeat && pName === heatPreset));
          }
        }
      }
    } catch {}
  }

  function syncSwatchAndResetButtons() {
    for (const key of Object.keys(COLOR_SLOTS)) {
      const val = customColors[key];
      const eff = getEffectiveSlotColor(key);
      const inputEl = el(`color-${key}`);
      if (inputEl) inputEl.value = eff;
      const swatchEl = el(`swatch-${key}`);
      if (swatchEl) {
        swatchEl.style.setProperty('--swatch-color', eff);
        swatchEl.style.background = eff;
      }
      const resetBtn = el(`reset-${key}`);
      if (resetBtn) {
        resetBtn.setAttribute('data-mode', val ? 'custom' : 'auto');
        if (key.startsWith('heatLvl')) {
          resetBtn.textContent = val ? '恢复' : '预设';
        } else if (key === 'heatLow' || key === 'heatHigh') {
          resetBtn.textContent = val ? '恢复预设' : '预设';
        } else {
          resetBtn.textContent = val ? '恢复默认' : '跟随主题';
        }
      }
    }
    const resetHeatLvlsBtn = el('reset-heat-lvls');
    if (resetHeatLvlsBtn) {
      const anyHeatLvl = Boolean(
        customColors.heatLvl0 || customColors.heatLvl1 || customColors.heatLvl2 || customColors.heatLvl3 || customColors.heatLvl4 ||
        customColors.heatLow || customColors.heatHigh
      );
      resetHeatLvlsBtn.setAttribute('data-mode', anyHeatLvl ? 'custom' : 'auto');
    }
    // 面板 A 中的镜像色块按钮同步
    const mirrorMap = {
      'swatch-panelBg-tokens': 'panelBg',
      'swatch-tokenTotal-tokens': 'tokenTotal',
      'swatch-tokenAccent-tokens': 'tokenAccent'
    };
    for (const [id, slot] of Object.entries(mirrorMap)) {
      const sw = el(id);
      if (sw) {
        const eff = getEffectiveSlotColor(slot);
        sw.style.setProperty('--swatch-color', eff);
        sw.style.background = eff;
      }
    }
    const resetBgTokens = el('reset-panelBg-tokens');
    if (resetBgTokens) {
      const hasBg = Boolean(customColors.panelBg);
      resetBgTokens.setAttribute('data-mode', hasBg ? 'custom' : 'auto');
      resetBgTokens.textContent = hasBg ? '恢复默认' : '跟随主题';
    }
  }

  function applyCustomColors() {
    for (const [key, cssVar] of Object.entries(COLOR_SLOTS)) {
      const val = customColors[key];
      if (val) {
        host.style.setProperty(cssVar, val);
      } else if (host.style.removeProperty) {
        host.style.removeProperty(cssVar);
      } else {
        host.style.setProperty(cssVar, '');
      }
    }
    if (customColors.panelBg) {
      const lum = parseRgbLuminance(customColors.panelBg);
      if (lum != null) {
        host.setAttribute('data-panel-tone', lum > 0.55 ? 'light' : 'dark');
      }
    } else {
      host.removeAttribute('data-panel-tone');
    }
    applyHeatmapPalette();
    syncSwatchAndResetButtons();
    if (activeHeatView === 'weekly') renderHeatmapWeekly();
    else if (activeHeatView === 'monthly') renderHeatmapMonthly();
    else if (activeHeatView === 'yearly') renderHeatmapYearly();
    else if (activeHeatView === 'cum') renderHeatmapCum();
  }

  function setCustomColor(key, value) {
    if (!Object.prototype.hasOwnProperty.call(COLOR_SLOTS, key)) return;
    const raw = value ? String(value).trim() : '';
    const norm = raw ? (normalizeHex(raw) || raw) : '';
    customColors[key] = norm;
    if (key === 'heatLow' && norm) customColors.heatLvl0 = '';
    if (key === 'heatHigh' && norm) customColors.heatLvl4 = '';
    saveCustomColors();
    applyCustomColors();
  }

  function setHeatPreset(presetName) {
    if (!HEAT_PRESETS[presetName]) return;
    heatPreset = presetName;
    customColors.heatLow = '';
    customColors.heatHigh = '';
    for (let i = 0; i < 5; i++) {
      customColors[`heatLvl${i}`] = '';
    }
    saveCustomColors();
    applyCustomColors();
  }

  function resetHeatmapLevels() {
    customColors.heatLow = '';
    customColors.heatHigh = '';
    for (let i = 0; i < 5; i++) {
      customColors[`heatLvl${i}`] = '';
    }
    saveCustomColors();
    applyCustomColors();
  }

  function resetCustomColors() {
    for (const key of Object.keys(COLOR_SLOTS)) customColors[key] = '';
    heatPreset = 'terracotta';
    saveCustomColors();
    applyCustomColors();
  }

  function applyTheme() {
    const activeTheme = resolveTheme();
    host.setAttribute('data-theme', activeTheme);
    // 仅「自动」模式直接桥接宿主 Onyx 令牌；手动浅色/深色使用 Onyx 匹配的显式兜底值，避免白底白字
    host.setAttribute('data-theme-mode', currentThemeMode === 'light' || currentThemeMode === 'dark' ? currentThemeMode : 'auto');
    const btns = [el('theme-toggle'), el('theme-toggle-tokens')].filter(Boolean);
    btns.forEach(btn => {
      if (currentThemeMode === 'auto') {
        btn.textContent = '自动';
        btn.title = `当前主题：跟随宿主 (${activeTheme === 'light' ? '浅色' : '深色'})\n点击切换为：浅色模式`;
      } else if (currentThemeMode === 'light') {
        btn.textContent = '浅色';
        btn.title = '当前主题：浅色模式 (固定)\n点击切换为：深色模式';
      } else {
        btn.textContent = '深色';
        btn.title = '当前主题：深色模式 (固定)\n点击切换为：跟随宿主';
      }
    });
    applyHeatmapPalette();
    syncSwatchAndResetButtons();
    if (activeHeatView === 'weekly') renderHeatmapWeekly();
    else if (activeHeatView === 'monthly') renderHeatmapMonthly();
    else if (activeHeatView === 'yearly') renderHeatmapYearly();
    else if (activeHeatView === 'cum') renderHeatmapCum();
    syncNativeOverlayTheme();
  }

  let lastSyncedOverlayKey = '';
  function syncNativeOverlayTheme() {
    try {
      if (typeof window === 'undefined') return;
      if (window.electronNative?.customWindowControls === true) return;
      const isLight = resolveTheme() === 'light';
      const rootEl = document.body || document.documentElement;
      const cs = (rootEl && typeof window.getComputedStyle === 'function') ? window.getComputedStyle(rootEl) : null;
      const bg = cs?.getPropertyValue?.('--shell-canvas')?.trim()
        || cs?.getPropertyValue?.('--shell')?.trim()
        || cs?.getPropertyValue?.('--background')?.trim()
        || (isLight ? '#FAFAFA' : '#131313');
      const fg = cs?.getPropertyValue?.('--secondary-foreground')?.trim()
        || cs?.getPropertyValue?.('--foreground')?.trim()
        || (isLight ? '#383A42' : '#FAFAFA');
      const titlebar = findHostTitlebar();
      const tbRect = titlebar?.getBoundingClientRect ? titlebar.getBoundingClientRect() : null;
      const topMenuBarBottom = (tbRect && tbRect.height > 0 && tbRect.top >= 20) ? Math.round(tbRect.top) : 0;
      const targetHeightCssPx = topMenuBarBottom > 0 ? Math.max(28, Math.min(40, topMenuBarBottom)) : 40;
      const syncKey = `${bg}|${fg}|${targetHeightCssPx}`;
      if (syncKey === lastSyncedOverlayKey) return;
      lastSyncedOverlayKey = syncKey;
      if (typeof window.contextMeterAPI?.syncOverlay === 'function') {
        void window.contextMeterAPI.syncOverlay({ color: bg, symbolColor: fg, heightCssPx: targetHeightCssPx });
      } else if (typeof window.electronNative?.setTitleBarOverlay === 'function') {
        void window.electronNative.setTitleBarOverlay({ color: bg, symbolColor: fg });
      }
    } catch {}
  }

  function cycleTheme() {
    if (currentThemeMode === 'auto') currentThemeMode = 'light';
    else if (currentThemeMode === 'light') currentThemeMode = 'dark';
    else currentThemeMode = 'auto';
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem('ag_theme_mode', currentThemeMode);
    } catch {}
    applyTheme();
  }

  let themeObserver = null;
  try {
    if (typeof MutationObserver !== 'undefined' && document.body) {
      themeObserver = new MutationObserver(() => {
        if (currentThemeMode === 'auto') applyTheme();
      });
      themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
      if (document.documentElement) {
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
      }
    }
  } catch {}

  applyTheme();
  applyCustomColors();

  // =========================================================================
  // 自定义「颜色选取器」面板交互逻辑（吸管 + 预设圆点 + SV主色区 + 色相条 + HEX/RGB/HSL）
  // =========================================================================
  let activePickerSlot = null;
  let activePickerAnchor = null;
  let cpHsv = { h: 265, s: 77, v: 72 };

  function syncPickerUiFromHsv(skipInputId = '', exactRgb = null) {
    const rgb = exactRgb || hsvToRgb(cpHsv.h, cpHsv.s, cpHsv.v);
    const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);

    const svArea = el('cp-sv-area');
    const svThumb = el('cp-sv-thumb');
    const hueThumb = el('cp-hue-thumb');
    const sidePreview = el('cp-side-preview');
    if (svArea) svArea.style.backgroundColor = `hsl(${cpHsv.h}, 100%, 50%)`;
    if (svThumb) {
      svThumb.style.left = `${cpHsv.s}%`;
      svThumb.style.top = `${100 - cpHsv.v}%`;
    }
    if (hueThumb) {
      hueThumb.style.left = `${(cpHsv.h / 360) * 100}%`;
    }
    if (sidePreview) {
      sidePreview.style.background = hex;
    }

    const inHex = el('cp-input-hex');
    const inRgb = el('cp-input-rgb');
    const inHsl = el('cp-input-hsl');
    if (inHex && skipInputId !== 'cp-input-hex') inHex.value = hex;
    if (inRgb && skipInputId !== 'cp-input-rgb') inRgb.value = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
    if (inHsl && skipInputId !== 'cp-input-hsl') inHsl.value = `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`;
    return hex;
  }

  function applyPickerHex(hexStr, skipInputId = '') {
    const norm = normalizeHex(hexStr);
    if (!norm) return false;
    const rgb = hexToRgb(norm);
    if (!rgb) return false;
    cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    const appliedHex = syncPickerUiFromHsv(skipInputId, rgb);
    if (activePickerSlot) {
      setCustomColor(activePickerSlot, appliedHex);
    }
    return true;
  }

  function positionColorPickerPopover() {
    const pop = el('color-picker-popover');
    if (!pop || pop.hidden) return;
    try {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      const popW = 304;
      const popH = 330;
      let minLeft = 12;
      if (typeof document.querySelector === 'function') {
        const navEl = document.querySelector('div[role="navigation"]');
        if (navEl?.getBoundingClientRect) {
          const nr = navEl.getBoundingClientRect();
          if (nr.width > 0 && nr.left <= 8 && nr.right < vw - 320) {
            minLeft = Math.ceil(nr.right + 12);
          }
        }
      }
      let left = Math.round((vw - popW) / 2);
      let top = 90;
      if (activePickerAnchor?.getBoundingClientRect) {
        const ar = activePickerAnchor.getBoundingClientRect();
        if (ar.width > 0 || ar.height > 0) {
          left = Math.round(ar.right - popW);
          top = Math.round(ar.bottom + 6);
          if (top + popH > vh - 12 && ar.top > popH + 12) {
            top = Math.round(ar.top - popH - 6);
          }
        }
      }
      left = Math.max(minLeft, Math.min(vw - popW - 12, left));
      top = Math.max(42, Math.min(vh - popH - 12, top));
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
    } catch {}
  }

  function openColorPicker(slotKey, anchorEl = null, labelText = '') {
    if (!Object.prototype.hasOwnProperty.call(COLOR_SLOTS, slotKey)) return;
    activePickerSlot = slotKey;
    activePickerAnchor = anchorEl;
    const pop = el('color-picker-popover');
    const lbl = el('cp-target-name');
    if (lbl) lbl.textContent = labelText ? `· ${labelText}` : `· ${slotKey}`;
    const cpResetBtn = el('cp-reset-slot');
    if (cpResetBtn) {
      cpResetBtn.textContent = slotKey.startsWith('heat') ? '恢复该档预设' : '跟随主题';
    }
    const startHex = getEffectiveSlotColor(slotKey);
    const rgb = hexToRgb(startHex) || { r: 101, g: 42, b: 183 };
    cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    syncPickerUiFromHsv();
    if (pop) {
      pop.hidden = false;
      positionColorPickerPopover();
    }
  }

  function closeColorPicker() {
    const pop = el('color-picker-popover');
    if (pop) pop.hidden = true;
    activePickerSlot = null;
    activePickerAnchor = null;
  }

  const HEAT_LVL_LABELS = [
    '色阶第 1 档（少/无用量）',
    '色阶第 2 档（低用量）',
    '色阶第 3 档（中等用量）',
    '色阶第 4 档（高用量）',
    '色阶第 5 档（多/峰值用量）'
  ];

  // 绑定所有颜色色块与恢复按钮事件
  for (const key of Object.keys(COLOR_SLOTS)) {
    const inputEl = el(`color-${key}`);
    const resetBtn = el(`reset-${key}`);
    const swatchBtn = el(`swatch-${key}`);
    inputEl?.addEventListener('input', e => setCustomColor(key, e.target?.value || ''));
    inputEl?.addEventListener('change', e => setCustomColor(key, e.target?.value || ''));
    resetBtn?.addEventListener('click', () => {
      setCustomColor(key, '');
      if (activePickerSlot === key) {
        const eff = getEffectiveSlotColor(key);
        const rgb = hexToRgb(eff) || { r: 101, g: 42, b: 183 };
        cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
        syncPickerUiFromHsv();
      }
    });
    swatchBtn?.addEventListener('click', e => {
      e?.stopPropagation?.();
      openColorPicker(key, swatchBtn, swatchBtn.getAttribute('data-color-label') || key);
    });
  }

  // 热力图右下角「少 ▢▢▢▢▢ 多」5 个小色块图例直接点击弹出颜色选取器单独调色
  for (let i = 0; i < 5; i++) {
    const legBtn = el(`heat-leg-${i}`);
    const slotKey = `heatLvl${i}`;
    legBtn?.addEventListener('click', e => {
      e?.stopPropagation?.();
      openColorPicker(slotKey, legBtn, legBtn.getAttribute('data-color-label') || HEAT_LVL_LABELS[i]);
    });
  }
  el('reset-heat-lvls')?.addEventListener('click', () => {
    resetHeatmapLevels();
    if (activePickerSlot?.startsWith('heat')) {
      const eff = getEffectiveSlotColor(activePickerSlot);
      const rgb = hexToRgb(eff) || { r: 101, g: 42, b: 183 };
      cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
      syncPickerUiFromHsv();
    }
  });

  // 面板 A 镜像色块与预设按钮事件
  ['swatch-panelBg-tokens', 'swatch-tokenTotal-tokens', 'swatch-tokenAccent-tokens'].forEach(id => {
    const btn = el(id);
    btn?.addEventListener('click', e => {
      e?.stopPropagation?.();
      const slot = btn.getAttribute('data-color-slot');
      if (slot) openColorPicker(slot, btn, btn.getAttribute('data-color-label') || slot);
    });
  });
  el('reset-panelBg-tokens')?.addEventListener('click', () => setCustomColor('panelBg', ''));
  el('reset-all-colors')?.addEventListener('click', () => { resetCustomColors(); closeColorPicker(); });
  el('reset-all-colors-tokens')?.addEventListener('click', () => { resetCustomColors(); closeColorPicker(); });

  try {
    for (const groupId of ['heat-preset-group', 'heat-inline-presets']) {
      const presetGroup = el(groupId);
      if (presetGroup?.querySelectorAll) {
        for (const btn of presetGroup.querySelectorAll('[data-heat-preset]')) {
          btn.addEventListener('click', () => {
            const p = btn.getAttribute('data-heat-preset');
            if (p) setHeatPreset(p);
          });
        }
      }
    }
  } catch {}

  // 颜色选取器内部控件绑定（SV 拖拽、Hue 拖拽、预设圆点、吸管、HEX/RGB/HSL 输入与复制）
  el('cp-close')?.addEventListener('click', closeColorPicker);
  el('cp-reset-slot')?.addEventListener('click', () => {
    if (activePickerSlot) {
      setCustomColor(activePickerSlot, '');
      const eff = getEffectiveSlotColor(activePickerSlot);
      const rgb = hexToRgb(eff) || { r: 101, g: 42, b: 183 };
      cpHsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
      syncPickerUiFromHsv();
    }
  });

  try {
    const presetsWrap = el('cp-presets');
    if (presetsWrap?.querySelectorAll) {
      for (const dot of presetsWrap.querySelectorAll('[data-cp-hex]')) {
        dot.addEventListener('click', () => {
          const hex = dot.getAttribute('data-cp-hex');
          if (hex) applyPickerHex(hex);
        });
      }
    }
  } catch {}

  el('cp-eyedropper')?.addEventListener('click', async () => {
    const statusEl = el('cp-status-msg');
    try {
      if (typeof window !== 'undefined' && typeof window.EyeDropper === 'function') {
        const dropper = new window.EyeDropper();
        const res = await dropper.open();
        if (res?.sRGBHex) {
          applyPickerHex(res.sRGBHex);
          if (statusEl) statusEl.textContent = `已吸取 ${res.sRGBHex.toUpperCase()}`;
        }
      } else {
        el('cp-input-hex')?.focus?.();
        if (statusEl) statusEl.textContent = '当前环境不支持原生吸管，可直接粘贴 HEX';
      }
    } catch {}
  });

  el('cp-input-hex')?.addEventListener('input', e => {
    const raw = e.target?.value || '';
    const norm = normalizeHex(raw);
    if (norm) {
      applyPickerHex(norm, 'cp-input-hex');
      const statusEl = el('cp-status-msg');
      if (statusEl) statusEl.textContent = `已应用 ${norm.toUpperCase()}`;
    }
  });
  el('cp-input-hex')?.addEventListener('change', e => {
    const raw = e.target?.value || '';
    const norm = normalizeHex(raw);
    if (norm) applyPickerHex(norm);
  });

  el('cp-input-rgb')?.addEventListener('input', e => {
    const norm = normalizeHex(e.target?.value || '');
    if (norm) applyPickerHex(norm, 'cp-input-rgb');
  });
  el('cp-input-hsl')?.addEventListener('input', e => {
    const norm = normalizeHex(e.target?.value || '');
    if (norm) applyPickerHex(norm, 'cp-input-hsl');
  });

  function copyPickerText(inputId, label) {
    const input = el(inputId);
    const val = input?.value || '';
    if (!val) return;
    try {
      navigator?.clipboard?.writeText?.(val);
    } catch {}
    const statusEl = el('cp-status-msg');
    if (statusEl) statusEl.textContent = `✔ 已复制 ${label}: ${val}`;
  }
  el('cp-copy-hex')?.addEventListener('click', () => copyPickerText('cp-input-hex', 'HEX'));
  el('cp-copy-rgb')?.addEventListener('click', () => copyPickerText('cp-input-rgb', 'RGB'));
  el('cp-copy-hsl')?.addEventListener('click', () => copyPickerText('cp-input-hsl', 'HSL'));

  const svAreaEl = el('cp-sv-area');
  const hueWrapEl = el('cp-hue-wrap');
  let draggingSv = false;
  let draggingHue = false;

  function updateSvFromPointer(e) {
    if (!svAreaEl?.getBoundingClientRect) return;
    const r = svAreaEl.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const s = clampNum(((e.clientX - r.left) / r.width) * 100, 0, 100);
    const v = clampNum(100 - ((e.clientY - r.top) / r.height) * 100, 0, 100);
    cpHsv.s = Math.round(s);
    cpHsv.v = Math.round(v);
    const hex = syncPickerUiFromHsv();
    if (activePickerSlot) setCustomColor(activePickerSlot, hex);
  }

  function updateHueFromPointer(e) {
    if (!hueWrapEl?.getBoundingClientRect) return;
    const r = hueWrapEl.getBoundingClientRect();
    if (!r.width) return;
    const h = clampNum(((e.clientX - r.left) / r.width) * 360, 0, 360);
    cpHsv.h = Math.round(h);
    const hex = syncPickerUiFromHsv();
    if (activePickerSlot) setCustomColor(activePickerSlot, hex);
  }

  svAreaEl?.addEventListener('mousedown', e => {
    draggingSv = true;
    updateSvFromPointer(e);
  });
  hueWrapEl?.addEventListener('mousedown', e => {
    draggingHue = true;
    updateHueFromPointer(e);
  });
  const onPointerMove = e => {
    if (draggingSv) updateSvFromPointer(e);
    else if (draggingHue) updateHueFromPointer(e);
  };
  const onPointerUp = () => {
    draggingSv = false;
    draggingHue = false;
  };
  try {
    window.addEventListener?.('mousemove', onPointerMove);
    window.addEventListener?.('mouseup', onPointerUp);
  } catch {}

  // =========================================================================
  // 模块 2: 宿主布局挂载、右上角原生窗口控制区预留、渐进式宽度收缩与悬浮层定位
  // =========================================================================
  let resizeObserver = null;
  let hostDomObserver = null;
  let observedTitlebar = null;
  let layoutRaf = 0;

  function findHostTitlebar() {
    try {
      if (typeof document.querySelector !== 'function') return null;
      return document.querySelector('[class*="@container/titlebar"]');
    } catch {
      return null;
    }
  }

  // 仅当候选节点确实是「窗口顶边右上角工具栏簇」时才视为 WCO 留白宿主（排除 div.absolute.right-0 侧边抽屉 / 下移的工具栏）
  function isTopRightToolbarCluster(node) {
    try {
      if (!node) return false;
      if (typeof node.getBoundingClientRect !== 'function') return true;
      const r = node.getBoundingClientRect();
      if (!r || (r.width === 0 && r.height === 0)) return false;
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 0;
      if (r.top >= 20 || r.height > 48) return false;
      if (vw > 0 && vw - r.right > 260) return false;
      return true;
    } catch {
      return false;
    }
  }

  function findTopRightCluster() {
    try {
      if (typeof document.querySelector !== 'function') return null;
      const auxToggle = document.querySelector('[data-testid="toggle-aux-sidebar"]');
      if (auxToggle?.closest) {
        const cluster = auxToggle.closest('div.absolute.right-0.top-0') || auxToggle.closest('div.absolute.right-0');
        if (cluster && isTopRightToolbarCluster(cluster)) return cluster;
      }
      const fallback = document.querySelector('div.h-screen.w-screen > div.flex-1 > div.absolute.right-0.top-0.z-50')
        || document.querySelector('div.h-screen.w-screen > div.flex-1 > div.absolute.right-0.z-50');
      return fallback && isTopRightToolbarCluster(fallback) ? fallback : null;
    } catch {
      return null;
    }
  }

  function hasHostNativeWindowControlsReserve(topRight) {
    try {
      if (topRight?.querySelector?.('[data-testid="window-controls-reserve"]')) return true;
      if (typeof document.querySelector === 'function') {
        if (document.querySelector('[data-testid="window-controls-reserve"], [data-testid="legacy-window-controls-reserve"]')) {
          return true;
        }
      }
    } catch {}
    return false;
  }

  // 动态计算右上角原生窗口控制区（Minimize / Maximize / Close）需额外补偿的宽度（CSS px）
  // Antigravity v2.38+/v2.39+ 已原生渲染 [data-testid="window-controls-reserve"] 并通过 ResizeObserver 维护 --right-cluster-width，此时严禁重复补留白或覆写变量
  function computeWindowControlsReserve(topRight) {
    try {
      const plat = (typeof navigator !== 'undefined' && navigator.platform) || '';
      if (/^Mac|iPhone|iPad/i.test(plat)) {
        return { addWidth: 0, totalWidth: 0, nativeManaged: true };
      }
      if (hasHostNativeWindowControlsReserve(topRight)) {
        return { addWidth: 0, totalWidth: 0, nativeManaged: true };
      }
      if (topRight?.getBoundingClientRect) {
        const tr = topRight.getBoundingClientRect();
        // 若顶部已单独渲染菜单栏（top >= 20，如 v2.30+ 30~35px 菜单栏），则 40px 工具栏不在窗口顶边，无需重复留白
        if (tr.height > 0 && tr.top >= 20) {
          return { addWidth: 0, totalWidth: 0, nativeManaged: false };
        }
      }
      const titlebar = findHostTitlebar();
      if (titlebar?.getBoundingClientRect) {
        const tb = titlebar.getBoundingClientRect();
        if (tb.height > 0 && tb.top >= 20) {
          return { addWidth: 0, totalWidth: 0, nativeManaged: false };
        }
      }
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 0;
      let rawCssWidth = 0;
      // 优先 1: 标准 WCO 接口 navigator.windowControlsOverlay
      const wco = typeof navigator !== 'undefined' ? navigator.windowControlsOverlay : null;
      if (wco?.visible && typeof wco.getTitlebarAreaRect === 'function') {
        const rect = wco.getTitlebarAreaRect();
        if (rect && rect.width > 0 && vw > 0 && rect.width < vw) {
          rawCssWidth = Math.max(0, Math.ceil(vw - rect.right));
        }
      }
      // 优先 2: 根据宿主 customWindowControls（96px）或 Electron titleBarOverlay（138 OS DIP）与实时缩放比动态换算
      if (rawCssWidth <= 0) {
        const isCustomControls = typeof window !== 'undefined' && window.electronNative?.customWindowControls === true;
        const baseDipWidth = isCustomControls ? 104 : 138;
        let zoomFactor = 1;
        if (!isCustomControls && typeof window !== 'undefined') {
          const nativeZoom = window.electronNative?.getZoomLevel?.();
          if (typeof nativeZoom === 'number' && nativeZoom >= 0.25 && nativeZoom <= 5) {
            zoomFactor = nativeZoom;
          } else if (window.outerWidth > 0 && window.innerWidth > 0 && !(window.outerWidth === 160 && window.outerHeight === 28)) {
            const ratio = window.outerWidth / window.innerWidth;
            if (ratio >= 0.5 && ratio <= 5) zoomFactor = ratio;
          }
        }
        rawCssWidth = Math.ceil(baseDipWidth / zoomFactor);
      }
      let existingSpacerWidth = 0;
      if (topRight?.querySelectorAll) {
        const spacers = topRight.querySelectorAll('div[aria-hidden="true"]');
        for (const sp of spacers) {
          if (
            sp.id !== 'ag-wco-spacer' &&
            sp.getAttribute?.('data-testid') !== 'right-cluster-fade' &&
            sp.getBoundingClientRect
          ) {
            const pos = (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function')
              ? window.getComputedStyle(sp).position
              : '';
            if (pos === 'absolute' || pos === 'fixed') continue;
            existingSpacerWidth += Math.round(sp.getBoundingClientRect().width || parseFloat(sp.style?.width) || 0);
          }
        }
      }
      const addWidth = Math.max(0, rawCssWidth - existingSpacerWidth);
      return {
        addWidth,
        totalWidth: existingSpacerWidth + addWidth,
        nativeManaged: false
      };
    } catch {
      return { addWidth: 98, totalWidth: 98, nativeManaged: false };
    }
  }

  function syncWindowControlsOverlay() {
    if (state.disposed) return;
    try {
      const topRight = findTopRightCluster();
      const { addWidth: wcoWidth, totalWidth: totalWcoWidth, nativeManaged } = computeWindowControlsReserve(topRight);
      let spacer = typeof document.getElementById === 'function' ? document.getElementById('ag-wco-spacer') : null;
      if (!nativeManaged && topRight && wcoWidth > 0 && typeof document.createElement === 'function') {
        if (!spacer || spacer.parentElement !== topRight) {
          spacer?.remove?.();
          spacer = document.createElement('div');
          spacer.id = 'ag-wco-spacer';
          spacer.setAttribute('aria-hidden', 'true');
          topRight.appendChild(spacer);
        }
        const targetCss = `width:${wcoWidth}px;height:100%;flex-shrink:0;pointer-events:none;`;
        if (spacer.style.cssText !== targetCss) {
          spacer.style.cssText = targetCss;
        }
      } else if (spacer) {
        // 宿主已原生管理 window-controls-reserve / 工具栏簇消失 / 下移（top >= 20）时，无条件清理旧留白节点
        spacer.remove?.();
      }

      if (typeof document.head !== 'undefined' && document.head && typeof document.createElement === 'function') {
        let styleEl = typeof document.getElementById === 'function' ? document.getElementById('ag-topbar-host-fix') : null;
        if (!styleEl) {
          styleEl = document.createElement('style');
          styleEl.id = 'ag-topbar-host-fix';
          document.head.appendChild(styleEl);
        }
        const cssRules = [
          '[data-testid="pane-titlebar-toolbar"][data-reveal-on-hover]:has(#ag-context-meter) {',
          '  opacity: 1 !important;',
          '  pointer-events: auto !important;',
          '  position: static !important;',
          '  background: transparent !important;',
          '}',
          '#ag-context-meter {',
          '  -webkit-app-region: no-drag;',
          '}'
        ];
        if (!nativeManaged) {
          cssRules.unshift(
            '[data-aux-pane-focus-scope="true"] > div[data-active-tab-id] {',
            '  padding-right: calc(var(--right-cluster-width, 140px) - 4px) !important;',
            '}'
          );
          if (totalWcoWidth > 0) {
            cssRules.push(
              `.agy-layout-vars, [data-testid="pane-titlebar-toolbar"] { --right-cluster-width: ${44 + totalWcoWidth}px !important; }`,
              '[class*="@container/titlebar"],',
              '[data-aux-pane-focus-scope="true"] > div[data-active-tab-id],',
              'div[role="navigation"][aria-label] > div.shrink-0:first-child {',
              '  -webkit-app-region: drag;',
              '}',
              '[class*="@container/titlebar"] button,',
              '[class*="@container/titlebar"] a,',
              '[class*="@container/titlebar"] input,',
              '[class*="@container/titlebar"] [role="button"],',
              '[data-testid="pane-titlebar-toolbar"] > *,',
              '[data-aux-pane-focus-scope="true"] > div[data-active-tab-id] button,',
              '[data-aux-pane-focus-scope="true"] > div[data-active-tab-id] [data-tab-id],',
              'div[role="navigation"][aria-label] > div.shrink-0:first-child button,',
              'div[role="navigation"][aria-label] > div.shrink-0:first-child a {',
              '  -webkit-app-region: no-drag;',
              '}'
            );
          }
        }
        const cssText = cssRules.join('\n');
        if (styleEl.textContent !== cssText) {
          styleEl.textContent = cssText;
        }
      }
      syncNativeOverlayTheme();
    } catch {}
  }

  function ensureHostDocked() {
    if (state.disposed) return;
    syncWindowControlsOverlay();
    const titlebar = findHostTitlebar();
    if (titlebar) {
      // 自愈保护：若主对话区（div.flex[style*="min-width"]）的 inline flex-grow 被意外清空，立即恢复为 1，绝不覆写其他分栏属性
      try {
        const convPane = titlebar.closest?.('div.flex[style*="min-width"]');
        if (convPane?.style && (!convPane.style.flexGrow || convPane.style.flexGrow === '0')) {
          convPane.style.flexGrow = '1';
        }
      } catch {}

      let targetContainer = titlebar;
      try {
        const rightGroup = titlebar.querySelector(':scope > div.shrink-0') || titlebar.lastElementChild;
        if (rightGroup && rightGroup !== titlebar.firstElementChild) {
          targetContainer = rightGroup;
        }
      } catch {}

      if (host.parentElement !== targetContainer) {
        if (targetContainer.firstChild && targetContainer !== titlebar) {
          targetContainer.insertBefore(host, targetContainer.firstChild);
        } else {
          targetContainer.appendChild(host);
        }
      }
      host.setAttribute('data-dock', 'flow');
      try {
        host.style.removeProperty?.('right');
        host.style.removeProperty?.('top');
      } catch {}
      host.style.right = '';
      host.style.top = '';

      if (observedTitlebar !== titlebar) {
        observedTitlebar = titlebar;
        try {
          if (resizeObserver) {
            resizeObserver.disconnect();
            resizeObserver.observe(titlebar);
            if (document.body) resizeObserver.observe(document.body);
          }
        } catch {}
      }
    } else {
      const fallbackParent = document.body || document.documentElement;
      if (fallbackParent && host.parentElement !== fallbackParent) {
        fallbackParent.appendChild(host);
      }
      host.setAttribute('data-dock', 'fixed');
      updateFixedFallbackPosition();
    }
    updateResponsiveLayout();
  }

  function findNativeTopRightAnchor() {
    try {
      if (typeof document.querySelector !== 'function') return null;
      const buttons = Array.from(document.querySelectorAll('button, a, [role="button"]'));
      const openIdeBtn = buttons.find(b => {
        const text = (b.textContent || '').trim();
        return (text === 'Open IDE' || text === '打开 IDE' || text.includes('Open IDE') || text.includes('打开 IDE')) && b.getBoundingClientRect?.().top < 50;
      });
      if (openIdeBtn) {
        const parentGroup = openIdeBtn.closest('div.flex.items-center, div.absolute.right-0') || openIdeBtn;
        return parentGroup;
      }
      const auxToggle = document.querySelector('[data-testid="toggle-aux-sidebar"]');
      if (auxToggle?.closest) {
        const grp = auxToggle.closest('div.absolute.right-0.top-0') || auxToggle.closest('div.absolute.right-0');
        if (grp && isTopRightToolbarCluster(grp)) return grp;
        if (!auxToggle.getBoundingClientRect || auxToggle.getBoundingClientRect().top < 50) return auxToggle;
      }
      const fallback = document.querySelector('div.absolute.right-0.top-0') || document.querySelector('div.absolute.right-0.z-50');
      return fallback && isTopRightToolbarCluster(fallback) ? fallback : null;
    } catch {
      return null;
    }
  }

  function updateFixedFallbackPosition() {
    if (host.getAttribute?.('data-dock') === 'flow') {
      try {
        host.style.removeProperty?.('right');
        host.style.removeProperty?.('top');
      } catch {}
      host.style.right = '';
      host.style.top = '';
      return;
    }
    try {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      let rightOffset = 144;
      const anchor = findNativeTopRightAnchor();
      if (anchor?.getBoundingClientRect) {
        const r = anchor.getBoundingClientRect();
        if (r.width > 0 && r.left > 0 && r.left < vw) {
          rightOffset = Math.max(144, Math.ceil(vw - r.left + 6));
        }
      }
      host.style.top = '6px';
      host.style.right = `${rightOffset}px`;
    } catch {}
  }

  // 带迟滞区间（Hysteresis）的四阶段渐进收缩计算，防止临界宽度抖动
  function computeNextLayoutMode(availWidth, currentMode) {
    // 阈值设计：
    // wide <-> compact: 收缩 < 195px, 恢复 >= 210px
    // compact <-> minimal: 收缩 < 135px, 恢复 >= 150px
    // minimal <-> ring-only: 收缩 < 68px, 恢复 >= 82px
    if (availWidth == null || Number.isNaN(availWidth)) return 'wide';
    if (currentMode === 'wide') {
      if (availWidth < 68) return 'ring-only';
      if (availWidth < 135) return 'minimal';
      if (availWidth < 195) return 'compact';
      return 'wide';
    }
    if (currentMode === 'compact') {
      if (availWidth >= 210) return 'wide';
      if (availWidth < 68) return 'ring-only';
      if (availWidth < 135) return 'minimal';
      return 'compact';
    }
    if (currentMode === 'minimal') {
      if (availWidth >= 210) return 'wide';
      if (availWidth >= 150) return 'compact';
      if (availWidth < 68) return 'ring-only';
      return 'minimal';
    }
    // currentMode === 'ring-only'
    if (availWidth >= 210) return 'wide';
    if (availWidth >= 150) return 'compact';
    if (availWidth >= 82) return 'minimal';
    return 'ring-only';
  }

  function measureAvailableWidth() {
    try {
      const titlebar = findHostTitlebar();
      if (titlebar?.getBoundingClientRect) {
        const tbRect = titlebar.getBoundingClientRect();
        if (tbRect.width > 0) {
          const titleEl = titlebar.firstElementChild;
          const titleInner = titleEl?.firstElementChild;
          const contentStart = titleInner?.getBoundingClientRect
            ? Math.max(8, titleInner.getBoundingClientRect().left - tbRect.left)
            : (tbRect.left < 168 ? (168 - tbRect.left) : 12);
          const titleRealW = titleEl?.scrollWidth ? Math.min(320, titleEl.scrollWidth) : 160;
          const minTitleWidth = Math.max(150, titleRealW);
          let nativeButtonsWidth = 64;
          let rightPad = 8;
          const rightGroup = host.parentElement;
          if (rightGroup && rightGroup !== titlebar) {
            const auxOpen = typeof document.querySelector === 'function'
              && !!document.querySelector('[data-testid="side-panel-sash"], [data-testid="aux-pane-sash"], .agy-sheet[data-side-panel-docked="true"]');
            const root = typeof document.querySelector === 'function'
              ? document.querySelector('div.h-screen.w-screen, .agy-shell')
              : null;
            const rightClusterVar = root?.style?.getPropertyValue?.('--right-cluster-width')?.trim() || '';
            if (auxOpen) {
              rightPad = 8;
            } else if (rightClusterVar) {
              rightPad = Math.max(8, (parseFloat(rightClusterVar) || 44) - 4);
            } else {
              const computedPad = (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function')
                ? (parseFloat(window.getComputedStyle(rightGroup).paddingRight) || 0)
                : 0;
              const topRight = findTopRightCluster();
              const topRightW = topRight?.getBoundingClientRect ? (topRight.getBoundingClientRect().width || 0) : 0;
              rightPad = Math.max(8, computedPad, topRightW > 0 ? Math.ceil(topRightW + 4) : 0);
            }
            if (rightGroup.children) {
              let sum = 0;
              let btnCount = 0;
              for (const child of rightGroup.children) {
                if (
                  child !== host &&
                  child.getAttribute?.('aria-hidden') !== 'true' &&
                  child.getBoundingClientRect
                ) {
                  const w = child.getBoundingClientRect().width;
                  if (w > 0) {
                    sum += w;
                    btnCount += 1;
                  }
                }
              }
              if (sum > 0) nativeButtonsWidth = sum + Math.max(0, btnCount) * 4 + 6;
            }
          }
          return tbRect.width - contentStart - minTitleWidth - rightPad - nativeButtonsWidth;
        }
      }
      if (typeof window !== 'undefined' && window.innerWidth) {
        return window.innerWidth - 360;
      }
    } catch {}
    return 400;
  }

  function applyLayoutMode(nextMode) {
    if (!nextMode) return;
    const prev = state.layoutMode;
    state.layoutMode = nextMode;
    host.setAttribute('data-layout', nextMode);
    if (prev !== nextMode) {
      if (nextMode !== 'minimal') {
        const om = el('overflow-menu');
        if (om) om.hidden = true;
        el('badge-overflow')?.setAttribute('aria-expanded', 'false');
      }
      syncContextBadgeText();
      syncSpeedBadgeText();
      syncQuotaBadgeText();
    }
  }

  function updateResponsiveLayout() {
    if (state.disposed) return;
    syncWindowControlsOverlay();
    const avail = measureAvailableWidth();
    const nextMode = computeNextLayoutMode(avail, state.layoutMode);
    applyLayoutMode(nextMode);
    if (state.tooltipOpen) positionContextTooltip();
    if (isAnyPanelOpen() || !el('overflow-menu')?.hidden) positionFloatingPanels();
  }

  function scheduleLayoutSync() {
    if (state.disposed) return;
    if (typeof requestAnimationFrame === 'function') {
      if (layoutRaf) return;
      layoutRaf = requestAnimationFrame(() => {
        layoutRaf = 0;
        ensureHostDocked();
      });
    } else {
      ensureHostDocked();
    }
  }

  // 四个顶栏胶囊共用的悬停气泡：空间足够时优先在胶囊上方，顶部空间不足时自动翻转至下方，左右防裁切
  const TOOLTIP_ANCHORS = { context: 'badge', speed: 'badge-speed', quota: 'badge-quota', tokens: 'badge-tokens' };
  let tooltipAnchor = 'context';
  const tooltipContent = {
    context: { title: '上下文窗口', pct: '读取中…', detail: '' },
    speed: { title: '输出速度', pct: '等待模型输出', detail: '' },
    quota: { title: '订阅配额', pct: '读取中…', detail: '' },
    tokens: { title: 'Token 用量', pct: '读取中…', detail: '' }
  };

  function writeTooltipContent(kind) {
    const c = tooltipContent[kind] || tooltipContent.context;
    const t = el('ctx-tip-title'), p = el('ctx-tip-pct'), d = el('ctx-tip-detail');
    if (t && t.textContent !== c.title) t.textContent = c.title;
    if (p && p.textContent !== c.pct) p.textContent = c.pct;
    if (d && d.textContent !== c.detail) d.textContent = c.detail;
  }

  function setTooltipContent(kind, next) {
    tooltipContent[kind] = { ...tooltipContent[kind], ...next };
    if (tooltipAnchor === kind) {
      writeTooltipContent(kind);
      if (state.tooltipOpen) positionContextTooltip();
    }
  }

  function positionContextTooltip() {
    const tip = el('context-tooltip');
    const badge = el(TOOLTIP_ANCHORS[tooltipAnchor] || 'badge');
    if (!tip || !badge || !badge.getBoundingClientRect) return;
    try {
      const bRect = badge.getBoundingClientRect();
      if (bRect.width === 0 && bRect.height === 0) return;
      const tRect = tip.getBoundingClientRect ? tip.getBoundingClientRect() : { width: 190, height: 66 };
      const tipW = tRect.width || 190;
      const tipH = tRect.height || 66;
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      const gap = 7;

      const spaceAbove = bRect.top;
      const spaceBelow = vh - bRect.bottom;
      let top;
      if (spaceAbove >= tipH + gap + 6 || spaceAbove > spaceBelow) {
        top = bRect.top - tipH - gap;
        tip.setAttribute('data-placement', 'top');
      } else {
        top = bRect.bottom + gap;
        tip.setAttribute('data-placement', 'bottom');
      }
      top = Math.max(6, Math.min(vh - tipH - 6, Math.round(top)));

      let left = Math.round(bRect.left + bRect.width / 2 - tipW / 2);
      left = Math.max(8, Math.min(vw - tipW - 8, left));

      tip.style.top = `${top}px`;
      tip.style.left = `${left}px`;
    } catch {}
  }

  function showContextTooltip(anchor = 'context') {
    const tip = el('context-tooltip');
    if (!tip || isAnyPanelOpen()) return;
    tooltipAnchor = TOOLTIP_ANCHORS[anchor] ? anchor : 'context';
    tip.setAttribute('data-anchor', tooltipAnchor);
    writeTooltipContent(tooltipAnchor);
    state.tooltipOpen = true;
    tip.setAttribute('data-visible', 'true');
    positionContextTooltip();
  }

  function hideContextTooltip() {
    const tip = el('context-tooltip');
    if (!tip) return;
    state.tooltipOpen = false;
    tip.setAttribute('data-visible', 'false');
    if (tooltipAnchor !== 'context') {
      tooltipAnchor = 'context';
      tip.setAttribute('data-anchor', 'context');
      writeTooltipContent('context');
    }
  }

  let elevatedStackAncestor = null;
  let suppressOutsideClose = false;

  function syncHostStackingElevation(elevate) {
    try {
      if (elevate) {
        host.setAttribute('data-elevated', 'true');
        const z0 = host.closest?.('div.relative.z-0');
        if (z0?.style) {
          elevatedStackAncestor = z0;
          z0.style.zIndex = '100';
        }
      } else {
        host.removeAttribute('data-elevated');
        if (elevatedStackAncestor?.style) {
          elevatedStackAncestor.style.zIndex = '';
          elevatedStackAncestor = null;
        }
      }
    } catch {}
  }

  function dismissNativeOverlappingPanels() {
    try {
      if (typeof document.querySelector !== 'function') return;
      const overviewPanel = document.querySelector('.animate-overview-panel');
      if (overviewPanel) {
        const rect = overviewPanel.getBoundingClientRect ? overviewPanel.getBoundingClientRect() : { width: 1, height: 1 };
        if (rect.width > 0 && rect.height > 0) {
          const toggleBtn = document.querySelector('[data-testid="toggle-overview-panel"]');
          if (toggleBtn && typeof toggleBtn.click === 'function') {
            suppressOutsideClose = true;
            try {
              toggleBtn.click();
            } finally {
              suppressOutsideClose = false;
            }
          }
        }
      }
      const moreActionsBtn = document.querySelector('[data-testid="titlebar-more-actions"][aria-expanded="true"]');
      if (moreActionsBtn && typeof KeyboardEvent === 'function' && typeof document.dispatchEvent === 'function') {
        suppressOutsideClose = true;
        try {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        } finally {
          suppressOutsideClose = false;
        }
      }
    } catch {
      suppressOutsideClose = false;
    }
  }

  function getLeftProjectSidebarRight(vw) {
    try {
      if (typeof document.querySelector === 'function') {
        const navEl = document.querySelector('div[role="navigation"]');
        if (navEl?.getBoundingClientRect) {
          const nr = navEl.getBoundingClientRect();
          if (nr.width > 0 && nr.left <= 8 && nr.right > 0 && nr.right < vw - 260) {
            return Math.ceil(nr.right);
          }
        }
      }
    } catch {}
    return 0;
  }

  function positionFloatingPanels() {
    if (!host.getBoundingClientRect) return;
    try {
      const hRect = host.getBoundingClientRect();
      if (hRect.width === 0 && hRect.height === 0) return;
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      const top = Math.max(36, Math.min(vh - 120, Math.round(hRect.bottom + 6)));
      const navRight = getLeftProjectSidebarRight(vw);
      const minLeft = navRight > 0 ? Math.max(12, navRight + 12) : 12;

      const placePanel = (panelEl, targetW) => {
        if (!panelEl || panelEl.hidden) return;
        const maxAvailW = Math.max(260, vw - minLeft - 12);
        const effW = Math.min(targetW, maxAvailW);
        let left = Math.round(hRect.right - effW);
        left = Math.min(left, vw - effW - 12);
        left = Math.max(minLeft, left);
        panelEl.style.top = `${top}px`;
        panelEl.style.left = `${left}px`;
        panelEl.style.right = 'auto';
        panelEl.style.maxWidth = `${maxAvailW}px`;
        // 按实际可用宽度（而非视口 @media）切换紧凑布局：effW < 560 时统计卡 2×2
        panelEl.setAttribute?.('data-size', effW < 560 ? 's' : 'l');
      };

      placePanel(el('panel'), 450);
      placePanel(el('panel-tokens'), 730);
      placePanel(el('panel-quota'), 372);
      placePanel(el('overflow-menu'), 220);
      positionColorPickerPopover();
    } catch {}
  }

  try {
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => updateResponsiveLayout());
      if (document.body) resizeObserver.observe(document.body);
    }
    if (typeof MutationObserver !== 'undefined' && document.body) {
      hostDomObserver = new MutationObserver(() => {
        if (!host.isConnected || host.getAttribute('data-dock') !== 'flow' || !findHostTitlebar()?.contains?.(host)) {
          scheduleLayoutSync();
        }
      });
      hostDomObserver.observe(document.body, { childList: true, subtree: true });
    }
  } catch {}

  const onWindowResize = () => updateResponsiveLayout();
  const onWindowFocus = () => host.setAttribute('data-window-active', 'true');
  const onWindowBlur = () => host.setAttribute('data-window-active', 'false');
  try {
    window.addEventListener?.('resize', onWindowResize);
    window.addEventListener?.('focus', onWindowFocus);
    window.addEventListener?.('blur', onWindowBlur);
    navigator?.windowControlsOverlay?.addEventListener?.('geometrychange', onWindowResize);
  } catch {}

  ensureHostDocked();

  // =========================================================================
  // 模块 3: 面板、气泡与溢出菜单交互
  // =========================================================================
  function withStepError(value, metadata) {
    const error = state.scan?.session?.currentError;
    if (!error || value?.error) return value;
    const lastStep = Math.max(-1, ...(metadata?.stepIndices || []), metadata?.chatModel?.chatStartMetadata?.startStepIndex ?? -1);
    if (lastStep > error.index) return value;
    const failure = summarize({ chatModel: { retryInfos: [{ error: error.text }] } }, { previousValidContext: value });
    return { ...(value || {}), ...failure, model: value?.model || '' };
  }

  function isAnyPanelOpen() {
    return !el('panel').hidden || !el('panel-tokens').hidden || Boolean(el('panel-quota') && !el('panel-quota').hidden);
  }

  function showPanel(target) {
    const pContext = el('panel');
    const pTokens = el('panel-tokens');
    const pQuota = el('panel-quota');
    const pOverflow = el('overflow-menu');
    const bContext = el('badge');
    const bSpeed = el('badge-speed');
    const bQuota = el('badge-quota');
    const bTokens = el('badge-tokens');
    const bOverflow = el('badge-overflow');

    if (pOverflow) pOverflow.hidden = true;
    bOverflow?.setAttribute('aria-expanded', 'false');

    if (target === 'tokens') {
      dismissNativeOverlappingPanels();
      hideContextTooltip();
      closeColorPicker();
      pContext.hidden = true;
      if (pQuota) pQuota.hidden = true;
      resetVaultAddForm(true);
      pTokens.hidden = false;
      bContext.setAttribute('aria-expanded', 'false');
      bSpeed?.setAttribute('aria-expanded', 'false');
      bQuota?.setAttribute('aria-expanded', 'false');
      bTokens.setAttribute('aria-expanded', 'true');
      syncHostStackingElevation(true);
      positionFloatingPanels();
      void syncTokenHistoryFromHost();
      renderActiveHeatView(true);
    } else if (target === 'quota') {
      dismissNativeOverlappingPanels();
      hideContextTooltip();
      closeColorPicker();
      pContext.hidden = true;
      pTokens.hidden = true;
      if (pQuota) pQuota.hidden = false;
      bContext.setAttribute('aria-expanded', 'false');
      bSpeed?.setAttribute('aria-expanded', 'false');
      bQuota?.setAttribute('aria-expanded', 'true');
      bTokens.setAttribute('aria-expanded', 'false');
      populateApiKeyInputsFromActiveSlot();
      renderQuotaCapsuleAndPanel(true);
      syncHostStackingElevation(true);
      positionFloatingPanels();
      if (typeof window !== 'undefined' && typeof window.contextMeterAPI?.getQuotaStatus === 'function') {
        void syncQuotaStatus(false);
      }
    } else if (target === 'context') {
      dismissNativeOverlappingPanels();
      hideContextTooltip();
      closeColorPicker();
      pTokens.hidden = true;
      if (pQuota) pQuota.hidden = true;
      resetVaultAddForm(true);
      pContext.hidden = false;
      bContext.setAttribute('aria-expanded', 'true');
      bSpeed?.setAttribute('aria-expanded', 'true');
      bQuota?.setAttribute('aria-expanded', 'false');
      bTokens.setAttribute('aria-expanded', 'false');
      syncHostStackingElevation(true);
      positionFloatingPanels();
    } else {
      pContext.hidden = true;
      pTokens.hidden = true;
      if (pQuota) pQuota.hidden = true;
      resetVaultAddForm(true);
      bContext.setAttribute('aria-expanded', 'false');
      bSpeed?.setAttribute('aria-expanded', 'false');
      bQuota?.setAttribute('aria-expanded', 'false');
      bTokens.setAttribute('aria-expanded', 'false');
      closeColorPicker();
      hidePopover();
      syncHostStackingElevation(false);
    }
  }

  function toggle(open, tab = 'context') {
    if (!open) {
      showPanel('none');
    } else {
      showPanel(tab === 'tokens' ? 'tokens' : (tab === 'quota' ? 'quota' : 'context'));
    }
  }

  function toggleContext() {
    if (!el('panel').hidden) showPanel('none');
    else showPanel('context');
  }

  function toggleTokens() {
    if (!el('panel-tokens').hidden) showPanel('none');
    else showPanel('tokens');
  }

  function toggleQuota() {
    const pQuota = el('panel-quota');
    if (pQuota && !pQuota.hidden) showPanel('none');
    else showPanel('quota');
  }

  function toggleOverflowMenu() {
    const pOverflow = el('overflow-menu');
    if (!pOverflow) return;
    const willOpen = pOverflow.hidden;
    showPanel('none');
    hideContextTooltip();
    if (willOpen) dismissNativeOverlappingPanels();
    pOverflow.hidden = !willOpen;
    el('badge-overflow')?.setAttribute('aria-expanded', String(willOpen));
    syncHostStackingElevation(willOpen);
    if (willOpen) positionFloatingPanels();
  }

  el('badge').addEventListener('click', toggleContext);
  el('badge-speed')?.addEventListener('click', toggleContext);
  el('badge-quota')?.addEventListener('click', toggleQuota);
  el('badge-tokens').addEventListener('click', toggleTokens);
  el('badge-overflow')?.addEventListener('click', toggleOverflowMenu);
  el('overflow-speed-btn')?.addEventListener('click', () => showPanel('context'));
  el('overflow-quota-btn')?.addEventListener('click', () => showPanel('quota'));
  el('overflow-tokens-btn')?.addEventListener('click', () => showPanel('tokens'));
  el('apikey-ledger-reopen')?.addEventListener('click', () => {
    if (quotaHostState.apiKeyStatus?.active) setActiveApiKeyHidden(false);
    else if (getActiveTeamProfile()?.active) setActiveTeamHidden(false);
    showPanel('quota');
  });
  el('panel-open-quota-btn')?.addEventListener('click', () => {
    if (quotaHostState.apiKeyStatus?.active) setActiveApiKeyHidden(false);
    else if (getActiveTeamProfile()?.active) setActiveTeamHidden(false);
    showPanel('quota');
  });
  el('close').addEventListener('click', () => showPanel('none'));
  el('close-tokens')?.addEventListener('click', () => showPanel('none'));
  el('close-quota')?.addEventListener('click', () => showPanel('none'));
  el('quota-refresh-btn')?.addEventListener('click', () => { void syncQuotaStatus(true); });
  el('ak-save-btn')?.addEventListener('click', () => { void saveApiKeyAnchorFromForm(); });
  el('ak-clear-btn')?.addEventListener('click', () => { void clearActiveApiKeyAnchor(); });
  el('ak-hide-btn')?.addEventListener('click', () => {
    void setActiveApiKeyHidden(true);
    showPanel('none');
  });
  el('tm-save-btn')?.addEventListener('click', () => { void saveTeamSettingsFromForm(); });
  el('tm-reset-cycle-btn')?.addEventListener('click', () => { void resetActiveTeamCycle(); });
  el('tm-hide-btn')?.addEventListener('click', () => {
    void setActiveTeamHidden(true);
    showPanel('none');
  });
  el('tm-weight-1')?.addEventListener('click', () => { void setTeamCarbonWeight(1); });
  el('tm-weight-3')?.addEventListener('click', () => { void setTeamCarbonWeight(3); });
  for (const inputId of ['tm-input-cap', 'tm-input-warn-pct']) {
    el(inputId)?.addEventListener('keydown', e => {
      if (e?.key === 'Enter') {
        e.preventDefault?.();
        void saveTeamSettingsFromForm();
      }
    });
  }
  for (const inputId of ['ak-input-balance', 'ak-input-warn']) {
    el(inputId)?.addEventListener('keydown', e => {
      if (e?.key === 'Enter') {
        e.preventDefault?.();
        void saveApiKeyAnchorFromForm();
      }
    });
  }
  el('ak-relaunch-btn')?.addEventListener('click', () => { void triggerHostRelaunch(); });
  el('kv-toggle-add-btn')?.addEventListener('click', () => { toggleVaultAddForm(); });
  el('kv-paste-btn')?.addEventListener('click', () => { void fillVaultKeyFromClipboard(); });
  el('kv-add-cancel-btn')?.addEventListener('click', () => { resetVaultAddForm(true); });
  el('kv-add-save-btn')?.addEventListener('click', () => { void submitVaultAddForm(false); });
  el('kv-add-activate-btn')?.addEventListener('click', () => { void submitVaultAddForm(true); });
  for (const inputId of ['kv-input-key', 'kv-input-label', 'kv-input-balance']) {
    el(inputId)?.addEventListener('keydown', e => {
      if (e?.key === 'Enter') {
        e.preventDefault?.();
        void submitVaultAddForm(true);
      } else if (e?.key === 'Escape') {
        e.preventDefault?.();
        resetVaultAddForm(true);
      }
    });
  }

  // 三个胶囊共用的悬停与键盘聚焦气泡（面板打开时不通过悬停误切，必须通过显式左键点击切换）
  for (const [kind, id] of Object.entries(TOOLTIP_ANCHORS)) {
    const anchorEl = el(id);
    if (!anchorEl) continue;
    anchorEl.addEventListener('mouseenter', () => {
      if (!isAnyPanelOpen()) showContextTooltip(kind);
    });
    anchorEl.addEventListener('mouseleave', () => hideContextTooltip());
    anchorEl.addEventListener('focus', () => {
      if (!isAnyPanelOpen()) showContextTooltip(kind);
    });
    anchorEl.addEventListener('blur', () => hideContextTooltip());
  }

  el('theme-toggle')?.addEventListener('click', cycleTheme);
  el('theme-toggle-tokens')?.addEventListener('click', cycleTheme);
  el('badge').addEventListener('contextmenu', e => { e.preventDefault(); cycleTheme(); });
  el('badge-tokens').addEventListener('contextmenu', e => { e.preventDefault(); cycleTheme(); });
  el('badge-speed')?.addEventListener('contextmenu', e => { e.preventDefault(); cycleTheme(); });
  el('badge-quota')?.addEventListener('contextmenu', e => { e.preventDefault(); cycleTheme(); });

  // 折叠区: 会话构成与诊断明细
  const btnDetails = el('btn-toggle-details');
  const drawerBody = el('drawer-body');
  const drawerArrow = el('drawer-arrow');
  btnDetails?.addEventListener('click', () => {
    if (!drawerBody) return;
    const isHidden = drawerBody.style.display === 'none' || !drawerBody.style.display;
    drawerBody.style.display = isHidden ? 'block' : 'none';
    if (drawerArrow) drawerArrow.textContent = isHidden ? '收起' : '展开';
    btnDetails.setAttribute('aria-expanded', String(isHidden));
  });

  // 主会话排行「展开全部 / 收起」
  let topSessionsExpanded = false;
  el('top-sessions-more')?.addEventListener('click', () => {
    topSessionsExpanded = !topSessionsExpanded;
    renderTopSessions();
  });

  // 区间账本 API 等值：键盘可达（Enter / 空格切换计价口径）
  const sumCostWrapEl = el('h-sum-cost-wrap');
  sumCostWrapEl?.setAttribute?.('role', 'button');
  sumCostWrapEl?.setAttribute?.('tabindex', '0');
  sumCostWrapEl?.addEventListener('keydown', e => {
    if (e?.key === 'Enter' || e?.key === ' ' || e?.key === 'Spacebar') {
      e.preventDefault?.();
      togglePricingMode();
    }
  });

  // 热力图视图切换（每天 / 每周 / 每月 / 今年 / 累计总量）与胶囊滑块动画
  function updateHeatTabThumb() {
    const thumb = el('h-tab-thumb');
    const wrap = el('h-tabs-wrap');
    if (!thumb || !wrap) return;
    const map = {
      daily: el('h-tab-daily'),
      weekly: el('h-tab-weekly'),
      monthly: el('h-tab-monthly'),
      yearly: el('h-tab-yearly'),
      cum: el('h-tab-cum')
    };
    const activeBtn = map[activeHeatView] || map.daily;
    if (!activeBtn) return;
    try {
      const wRect = wrap.getBoundingClientRect ? wrap.getBoundingClientRect() : null;
      const bRect = activeBtn.getBoundingClientRect ? activeBtn.getBoundingClientRect() : null;
      if (wRect && bRect && bRect.width > 0) {
        const left = Math.max(0, bRect.left - wRect.left);
        thumb.style.width = `${bRect.width}px`;
        thumb.style.transform = `translateX(${left}px)`;
      } else if (typeof activeBtn.offsetLeft === 'number' && activeBtn.offsetWidth > 0) {
        thumb.style.width = `${activeBtn.offsetWidth}px`;
        thumb.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
      }
    } catch {}
  }

  function renderActiveHeatView(forceRebuild = false) {
    updateHeatTabThumb();
    if (activeHeatView === 'weekly') {
      renderHeatmapWeekly();
    } else if (activeHeatView === 'monthly') {
      renderHeatmapMonthly();
    } else if (activeHeatView === 'yearly') {
      renderHeatmapYearly();
    } else if (activeHeatView === 'cum') {
      renderHeatmapCum();
    } else {
      renderHeatmapGrid(forceRebuild);
    }
  }

  function switchHeatView(view) {
    activeHeatView = view;
    const tabs = {
      daily: el('h-tab-daily'),
      weekly: el('h-tab-weekly'),
      monthly: el('h-tab-monthly'),
      yearly: el('h-tab-yearly'),
      cum: el('h-tab-cum')
    };
    const boxes = {
      daily: el('h-daily-box'),
      weekly: el('h-weekly-box'),
      monthly: el('h-monthly-box'),
      yearly: el('h-yearly-box'),
      cum: el('h-cum-box')
    };

    for (const [k, btn] of Object.entries(tabs)) {
      if (!btn) continue;
      if (btn.classList?.toggle) btn.classList.toggle('active', k === view);
      else btn.className = k === view ? 'heat-tab-btn active' : 'heat-tab-btn';
      btn.setAttribute?.('aria-selected', String(k === view));
      btn.setAttribute?.('tabindex', k === view ? '0' : '-1');
    }
    for (const box of Object.values(boxes)) {
      if (box) box.style.display = 'none';
    }
    hidePopover();
    updateHeatTabThumb();

    if (view === 'weekly') {
      if (boxes.weekly) boxes.weekly.style.display = 'flex';
      renderHeatmapWeekly();
    } else if (view === 'monthly') {
      if (boxes.monthly) boxes.monthly.style.display = 'flex';
      renderHeatmapMonthly();
    } else if (view === 'yearly') {
      if (boxes.yearly) boxes.yearly.style.display = 'flex';
      renderHeatmapYearly();
    } else if (view === 'cum') {
      if (boxes.cum) boxes.cum.style.display = 'block';
      renderHeatmapCum();
    } else {
      if (boxes.daily) boxes.daily.style.display = 'block';
      renderHeatmapGrid(true);
    }
  }

  el('h-tab-daily')?.addEventListener('click', () => switchHeatView('daily'));
  el('h-tab-weekly')?.addEventListener('click', () => switchHeatView('weekly'));
  el('h-tab-monthly')?.addEventListener('click', () => switchHeatView('monthly'));
  el('h-tab-yearly')?.addEventListener('click', () => switchHeatView('yearly'));
  el('h-tab-cum')?.addEventListener('click', () => switchHeatView('cum'));
  // 分段控件键盘导航（← / → / Home / End，符合 WAI-ARIA tablist）与初始漫游焦点属性
  const HEAT_VIEW_ORDER = ['daily', 'weekly', 'monthly', 'yearly', 'cum'];
  for (const v of HEAT_VIEW_ORDER) {
    const tBtn = el(`h-tab-${v}`);
    tBtn?.setAttribute?.('aria-selected', String(v === activeHeatView));
    tBtn?.setAttribute?.('tabindex', v === activeHeatView ? '0' : '-1');
  }
  el('h-tabs-wrap')?.addEventListener('keydown', e => {
    const idx = HEAT_VIEW_ORDER.indexOf(activeHeatView);
    let next = -1;
    if (e?.key === 'ArrowRight') next = (idx + 1) % HEAT_VIEW_ORDER.length;
    else if (e?.key === 'ArrowLeft') next = (idx - 1 + HEAT_VIEW_ORDER.length) % HEAT_VIEW_ORDER.length;
    else if (e?.key === 'Home') next = 0;
    else if (e?.key === 'End') next = HEAT_VIEW_ORDER.length - 1;
    if (next < 0) return;
    e.preventDefault?.();
    switchHeatView(HEAT_VIEW_ORDER[next]);
    el(`h-tab-${HEAT_VIEW_ORDER[next]}`)?.focus?.();
  });

  el('h-page-prev')?.addEventListener('click', () => {
    if (activeHeatView === 'monthly') {
      heatMonthOffset -= 1;
    } else if (activeHeatView === 'yearly') {
      heatYearOffset -= 1;
    } else {
      heatPageOffset -= 1;
    }
    renderActiveHeatView(true);
  });
  el('h-page-next')?.addEventListener('click', () => {
    if (activeHeatView === 'monthly') {
      if (heatMonthOffset < 0) heatMonthOffset += 1;
    } else if (activeHeatView === 'yearly') {
      if (heatYearOffset < 0) heatYearOffset += 1;
    } else if (heatPageOffset < 0) {
      heatPageOffset += 1;
    }
    renderActiveHeatView(true);
  });

  el('refresh').addEventListener('click', () => { if (state.route && !state.scanBusy) void scan(state.generation, state.route, true); });
  const outside = e => {
    if (suppressOutsideClose) return;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const target = e?.target;
    if (!path.includes(host) && !(target && host.contains?.(target))) {
      closeColorPicker();
      toggle(false);
      hideContextTooltip();
      const om = el('overflow-menu');
      if (om) om.hidden = true;
      syncHostStackingElevation(false);
    }
  };
  const escape = e => {
    if (e.key === 'Escape') {
      const pop = el('color-picker-popover');
      if (pop && !pop.hidden) {
        closeColorPicker();
        return;
      }
      toggle(false);
      hideContextTooltip();
      const om = el('overflow-menu');
      if (om) om.hidden = true;
      syncHostStackingElevation(false);
    }
  };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('click', outside, true);
  document.addEventListener('keydown', escape);

  // =========================================================================
  // 模块 4: 数据渲染、完整本地 Token 历史读取与首次使用日起算时间轴
  // =========================================================================
  function renderFiles(session) {
    const parent = el('files'); parent.replaceChildren();
    if (!session) { const item = document.createElement('p'); item.textContent = '正在读取全量会话附件引用…'; parent.appendChild(item); return; }
    if (!session.attachments.length) { const item = document.createElement('p'); item.textContent = '归档中没有上传附件引用。'; parent.appendChild(item); return; }
    for (const file of session.attachments) {
      const item = document.createElement('div'); item.className = 'file';
      const name = document.createElement('div'); name.className = 'file-name'; name.textContent = `${file.name} ${file.references > 1 ? `（引用 ${file.references} 次）` : ''}`;
      const detail = document.createElement('div'); detail.className = 'file-detail';
      const sizeInfo = file.width && file.height
        ? `${file.width}×${file.height} 像素`
        : (typeof file.chars === 'number' && file.chars > 0 ? `${fmt(file.chars)} 字符` : '');
      const tokenInfo = range(file) ? `${range(file)} token` : '内容 token 未知';
      detail.textContent = `${file.source === 'assistant' ? '模型输出附件 · ' : ''}${tokenInfo}${sizeInfo ? ` · ${sizeInfo}` : ''}${file.sheets != null ? ` · ${file.sheets} 个工作表，${fmt(file.cells)} 个单元格` : ''}${file.hiddenSheets ? `（含 ${file.hiddenSheets} 个隐藏表）` : ''}`;
      item.appendChild(name); item.appendChild(detail);
      if (file.unknownParts?.length) { const unknown = document.createElement('div'); unknown.className = 'file-unknown'; unknown.textContent = '未计全：' + file.unknownParts.join('；'); item.appendChild(unknown); }
      parent.appendChild(item);
    }
  }

  function setHoverExtra(text) {
    const extra = el('hover-extra');
    if (extra && extra.textContent !== text) {
      extra.textContent = text;
    }
  }

  const heatPop = el('heat-pop');
  const heatPopDate = el('heat-pop-date');
  const heatPopVal = el('heat-pop-val');
  const heatPopCost = el('heat-pop-cost');
  const heatPopDet = el('heat-pop-det');
  const heatPopNote = el('heat-pop-note');
  const heatPopModel = el('heat-pop-model');

  function hidePopover() {
    if (heatPop) heatPop.style.opacity = '0';
  }

  // 汇总若干日期的输入 / 输出 / 缓存与步数（供周 / 年 / 累计视图浮层使用统一三栏明细）
  function sumDailyRecs(dateKeys = []) {
    const map = ANTIGRAVITY_TOKEN_DATA.dailyMap || {};
    const out = { input: 0, output: 0, cache: 0, total: 0, steps: 0, activeDays: 0 };
    for (const k of dateKeys) {
      const r = map[k];
      if (!r) continue;
      out.input += Number(r.input) || 0;
      out.output += Number(r.output) || 0;
      out.cache += Number(r.cache) || 0;
      out.total += Number(r.total) || 0;
      out.steps += Number(r.steps) || 0;
      if ((Number(r.total) || 0) > 0) out.activeDays += 1;
    }
    return out;
  }

  // 5 个视图共用的浮层内容：标题 → 主值 + 右对齐美元等值 → 提示词/输出/缓存三栏 → 备注 → 模型构成
  function fillHeatPop({ title = '', tokens = 0, costUSD = 0, rec = null, note = '', costObj = null, emptyText = '0 Tokens' } = {}) {
    if (heatPopDate) heatPopDate.textContent = title;
    if (heatPopVal) heatPopVal.textContent = tokens > 0 ? `${fmtYi(tokens)} Tokens` : emptyText;
    if (heatPopCost) heatPopCost.textContent = costUSD > 0 ? `≈ ${fmtUSD(costUSD)}` : '';
    if (heatPopDet) {
      const hasRec = rec && ((Number(rec.input) || 0) + (Number(rec.output) || 0) + (Number(rec.cache) || 0)) > 0;
      if (hasRec) {
        heatPopDet.innerHTML = [
          ['提示词', rec.input],
          ['输出', rec.output],
          ['缓存', rec.cache]
        ].map(([label, v]) => `<div class="pop-det-col"><span class="pop-det-trans">${label}</span><span class="pop-det-val">${fmtYi(Number(v) || 0)}</span></div>`).join('');
        heatPopDet.style.display = 'grid';
      } else {
        heatPopDet.innerHTML = '';
        heatPopDet.style.display = 'none';
      }
    }
    if (heatPopNote) {
      heatPopNote.textContent = note || '';
      heatPopNote.style.display = note ? 'block' : 'none';
    }
    renderPopoverModelLine(costObj);
  }

  // 浮层定位：默认位于目标上方居中；水平夹紧在视口内，顶部空间不足时翻转到下方
  function positionHeatPop(rect) {
    if (!heatPop || !rect) return;
    try {
      const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
      let pw = 200;
      let ph = 96;
      const pr = heatPop.getBoundingClientRect ? heatPop.getBoundingClientRect() : null;
      if (pr && pr.width > 0) { pw = pr.width; ph = pr.height || ph; }
      const rw = Number(rect.width) || 0;
      const rh = Number(rect.height) || 0;
      const rTop = Number(rect.top) || 0;
      const rBottom = rect.bottom != null ? Number(rect.bottom) : rTop + rh;
      let left = Math.round((Number(rect.left) || 0) + rw / 2 - pw / 2);
      left = Math.max(8, Math.min(vw - pw - 8, left));
      let top = Math.round(rTop - ph - 8);
      if (top < 8) top = Math.round(rBottom + 8);
      top = Math.max(8, Math.min(vh - ph - 8, top));
      heatPop.style.left = `${left}px`;
      heatPop.style.top = `${top}px`;
      heatPop.style.opacity = '1';
    } catch {}
  }

  function renderPopoverModelLine(costObj) {
    if (!heatPopModel) return;
    const totalCost = Number(costObj?.totalCostUSD ?? costObj?.costUSD ?? 0) || 0;
    const models = Array.isArray(costObj?.models) ? costObj.models : [];
    const saved = Number(costObj?.cacheSavedUSD) || 0;
    if (models.length > 0 && totalCost > 0) {
      const topStr = models
        .slice(0, 3)
        .map(m => `${m.shortLabel} ${m.sharePct}%`)
        .join(' · ');
      const savedStr = saved >= 0.01 ? ` · 缓存省 ${fmtUSD(saved)}` : '';
      heatPopModel.textContent = `${topStr}${savedStr}`;
      heatPopModel.style.display = 'block';
    } else {
      heatPopModel.textContent = '';
      heatPopModel.style.display = 'none';
    }
  }

  function syncPricingModeButtons() {
    const isStd = pricingMode === 'standard';
    const label = isStd ? '标准零售价' : '优惠期实价';
    const tip = isStd
      ? '当前计价：官方 API 标准零售原价（不含限时特惠）\n点击切换为：发生日官方优惠实价'
      : '当前计价：发生日官方优惠实价（含 Google 2026.11-12 限时特惠）\n点击切换为：官方 API 标准零售原价';
    const toggleBtn = el('pricing-mode-toggle');
    if (toggleBtn) {
      toggleBtn.textContent = label;
      toggleBtn.setAttribute('data-mode', pricingMode);
      toggleBtn.title = tip;
    }
    const ctxBtn = el('ctx-pricing-mode-btn');
    if (ctxBtn) {
      ctxBtn.textContent = label;
      // 计价口径是「模式」而非告警：保持中性胶囊，标准零售价时仅以暖陶描边区分
      ctxBtn.className = 'key-pill pill-muted';
      ctxBtn.setAttribute('data-mode', pricingMode);
      ctxBtn.title = tip;
    }
  }

  function updateTokenCardsCosts() {
    if (typeof calculateIntervalCost !== 'function') return;
    const map = ANTIGRAVITY_TOKEN_DATA.dailyMap || {};
    const allKeys = Object.keys(map).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k) && map[k]?.total > 0);
    const todayStr = formatLocalYmd(new Date());
    const monthPrefix = todayStr.slice(0, 7);
    const yearPrefix = todayStr.slice(0, 4);
    const opts = {
      todayStr,
      pricingMode,
      cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs
    };
    const totalAgg = calculateIntervalCost(map, allKeys, opts);
    const todayAgg = calculateIntervalCost(map, allKeys.filter(k => k === todayStr), opts);
    const monthAgg = calculateIntervalCost(map, allKeys.filter(k => k.startsWith(monthPrefix)), opts);
    const yearAgg = calculateIntervalCost(map, allKeys.filter(k => k.startsWith(yearPrefix)), opts);

    const cTotal = el('t-total-cost');
    const cToday = el('t-today-cost');
    const cMonth = el('t-month-cost');
    const cYear = el('t-year-cost');
    if (cTotal) cTotal.textContent = `≈ ${fmtUSD(totalAgg.totalCostUSD)}`;
    if (cToday) cToday.textContent = `≈ ${fmtUSD(todayAgg.totalCostUSD)}`;
    if (cMonth) cMonth.textContent = `≈ ${fmtUSD(monthAgg.totalCostUSD)}`;
    if (cYear) {
      if (tokenCardMode === 'activeAvg') {
        const activeDays = Number(totalAgg.activeDays) || allKeys.length || 0;
        const avgUSD = Number(totalAgg.activeDailyAverageUSD) || (activeDays > 0 ? (Number(totalAgg.totalCostUSD) || 0) / activeDays : 0);
        cYear.textContent = `≈ ${fmtUSD(avgUSD)}/天`;
      } else {
        cYear.textContent = `≈ ${fmtUSD(yearAgg.totalCostUSD)}`;
      }
    }
    const sum = ANTIGRAVITY_TOKEN_DATA.summary || {};
    setTooltipContent('tokens', {
      title: 'Token 用量',
      pct: `累计 ${fmtYi(Number(sum.totalTokens || sum.grandTotalTokens) || 0)} · 今日 ${fmtYi(Number(sum.todayTokens) || 0)}`,
      detail: `API 等值 ≈ ${fmtUSD(totalAgg.totalCostUSD)} · 今日 ≈ ${fmtUSD(todayAgg.totalCostUSD)}`
    });
  }

  function setPricingMode(mode) {
    pricingMode = mode === 'standard' ? 'standard' : 'actual';
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem('ag_pricing_mode', pricingMode);
    } catch {}
    syncPricingModeButtons();
    updateTokenCardsCosts();
    renderTopSessions();
    renderActiveHeatView(false);
    render();
    return pricingMode;
  }

  function togglePricingMode() {
    return setPricingMode(pricingMode === 'actual' ? 'standard' : 'actual');
  }

  el('pricing-mode-toggle')?.addEventListener('click', togglePricingMode);
  el('ctx-pricing-mode-btn')?.addEventListener('click', togglePricingMode);
  el('h-sum-cost-wrap')?.addEventListener('click', togglePricingMode);
  syncPricingModeButtons();

  function fmtYi(n) {
    if (!n || n <= 0) return '0';
    if (n >= 1e9) return `${parseFloat((n / 1e9).toFixed(2))}B`;
    if (n >= 1e6) return `${parseFloat((n / 1e6).toFixed(2))}M`;
    if (n >= 1e3) return `${parseFloat((n / 1e3).toFixed(1))}K`;
    return n.toLocaleString('en-US');
  }

  function getLvl(t) {
    if (!t || t <= 0) return 0;
    if (t < 3e6) return 1;
    if (t < 15e6) return 2;
    if (t < 60e6) return 3;
    return 4;
  }

  function parseLocalYmd(ymd) {
    if (!ymd || typeof ymd !== 'string') return null;
    const m = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function formatLocalYmd(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  // 从 GeneratorMetadata 行提取该轮真实发生日期（YYYY-MM-DD / ISO 字符串 / 毫秒 / 秒 / {seconds}）
  function stepDateKey(row, cm) {
    const cands = [row?.dateKey, cm?.dateKey, cm?.usage?.dateKey, cm?.chatStartMetadata?.createdAt, cm?.createdAt, row?.createdAt, row?.timestamp, cm?.usage?.createdAt];
    for (const c of cands) {
      if (c == null || c === '') continue;
      if (typeof c === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.trim())) return c.trim();
      let ms = NaN;
      if (typeof c === 'string') ms = /^\d+$/.test(c) ? Number(c) * (c.length > 11 ? 1 : 1000) : Date.parse(c);
      else if (typeof c === 'number') ms = c > 1e12 ? c : c * 1000;
      else if (typeof c === 'object' && c.seconds != null) ms = Number(c.seconds) * 1000;
      if (Number.isFinite(ms) && ms > 0) return formatLocalYmd(new Date(ms));
    }
    return null;
  }

  function formatDotYmd(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}.${m}.${day}`;
  }

  function formatZhYmd(ymd) {
    const d = parseLocalYmd(ymd);
    if (!d) return ymd || '—';
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function addDays(baseDate, deltaDays) {
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
    d.setDate(d.getDate() + deltaDays);
    return d;
  }

  function getFirstUseDateStr() {
    const map = ANTIGRAVITY_TOKEN_DATA.dailyMap || {};
    const keys = Object.keys(map).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k) && (map[k]?.total > 0)).sort();
    if (keys.length) return keys[0];
    const declaredToken = ANTIGRAVITY_TOKEN_DATA.firstTokenDate;
    if (declaredToken && /^\d{4}-\d{2}-\d{2}$/.test(declaredToken)) return declaredToken;
    const declared = ANTIGRAVITY_TOKEN_DATA.firstUseDate;
    if (declared && /^\d{4}-\d{2}-\d{2}$/.test(declared)) return declared;
    return formatLocalYmd(new Date());
  }

  // 计算从「实际首次使用日」起算的动态时间轴窗口：
  // 未满一年时窗口为 [firstUseDate, today]（既无前置空白，也不向未来预支 11 个月空白）；满一年后为滚动 52 周窗口
  function computeTimelineWindow() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const firstStr = getFirstUseDateStr();
    const firstDate = parseLocalYmd(firstStr) || today;
    const maxYearDays = 52 * 7; // 364 天（12 个月 / 52 周上限）
    const elapsedDays = Math.max(1, Math.floor((today.getTime() - firstDate.getTime()) / 86400000) + 1);

    let winStart;
    let winEnd;
    let totalDays;
    let canPrev = false;
    let canNext = false;

    if (elapsedDays <= maxYearDays) {
      // 使用未满一年：起点为实际首次使用日，终点为今天（不生成次年整片未来空白）
      heatPageOffset = 0;
      winStart = new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate());
      winEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      totalDays = elapsedDays;
    } else {
      // 使用满一年后：默认窗口滚动为「以今天结尾的最近 12 个月」，且起点永不早于首次使用日；支持 ‹ / › 翻页回看更早归档
      totalDays = maxYearDays;
      const latestStart = addDays(today, -(maxYearDays - 1));
      const stepDays = 26 * 7; // 每次翻页半年度（26 周）
      let candidateStart = addDays(latestStart, heatPageOffset * stepDays);
      if (candidateStart.getTime() <= firstDate.getTime()) {
        candidateStart = new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate());
        const maxBackSteps = -Math.ceil((latestStart.getTime() - firstDate.getTime()) / (stepDays * 86400000));
        if (heatPageOffset < maxBackSteps) heatPageOffset = maxBackSteps;
      }
      winStart = candidateStart;
      winEnd = addDays(winStart, maxYearDays - 1);
      canPrev = winStart.getTime() > firstDate.getTime();
      canNext = heatPageOffset < 0;
    }

    const firstBadge = el('first-use-badge');
    if (firstBadge) firstBadge.textContent = `首次使用：${formatZhYmd(firstStr)}`;
    const rangeEl = el('h-win-range');
    const prevBtn = el('h-page-prev');
    const nextBtn = el('h-page-next');

    if (activeHeatView === 'monthly') {
      const minMonthIdx = firstDate.getFullYear() * 12 + firstDate.getMonth();
      const curMonthIdx = today.getFullYear() * 12 + today.getMonth();
      const minOffset = minMonthIdx - curMonthIdx;
      if (heatMonthOffset < minOffset) heatMonthOffset = minOffset;
      if (heatMonthOffset > 0) heatMonthOffset = 0;
      const targetDate = new Date(today.getFullYear(), today.getMonth() + heatMonthOffset, 1);
      if (rangeEl) rangeEl.textContent = `${targetDate.getFullYear()}年${targetDate.getMonth() + 1}月`;
      if (prevBtn) prevBtn.disabled = heatMonthOffset <= minOffset;
      if (nextBtn) nextBtn.disabled = heatMonthOffset >= 0;
    } else if (activeHeatView === 'yearly') {
      const minYearOffset = firstDate.getFullYear() - today.getFullYear();
      if (heatYearOffset < minYearOffset) heatYearOffset = minYearOffset;
      if (heatYearOffset > 0) heatYearOffset = 0;
      const targetYear = today.getFullYear() + heatYearOffset;
      if (rangeEl) rangeEl.textContent = `${targetYear}年度 (1月 – 12月)`;
      if (prevBtn) prevBtn.disabled = heatYearOffset <= minYearOffset;
      if (nextBtn) nextBtn.disabled = heatYearOffset >= 0;
    } else {
      if (rangeEl) rangeEl.textContent = `${formatDotYmd(winStart)} – ${formatDotYmd(winEnd)}`;
      if (prevBtn) prevBtn.disabled = !canPrev;
      if (nextBtn) nextBtn.disabled = !canNext;
    }

    return { firstStr, firstDate, today, winStart, winEnd, totalDays, canPrev, canNext };
  }

  function applyTokenHistoryPayload(payload) {
    if (!payload || typeof payload !== 'object') return false;
    const prevDailyMap = ANTIGRAVITY_TOKEN_DATA.dailyMap || {};
    const incomingHasRollups = Boolean(payload.sessionRollups && typeof payload.sessionRollups === 'object');
    const incomingSchema = Number(payload.pricingSchemaVersion) || (incomingHasRollups ? 3 : 0);
    const prevSchema = Number(ANTIGRAVITY_TOKEN_DATA.pricingSchemaVersion) || (ANTIGRAVITY_TOKEN_DATA.sessionRollups ? 3 : 0);
    // 热重载降级保护：当已持有 v3 归因/会话树而未重启的 v2.9 主进程 IPC 返回缺少 sessionRollups 的旧载荷时，
    // 忽略旧载荷中把 Hydrogen 等新模型打成 unattributed 的污染 models，保留 v3 归因并仅将今日增量记入当前活动模型
    const isLegacyDowngrade = Boolean(
      !incomingHasRollups && (ANTIGRAVITY_TOKEN_DATA.sessionRollups || prevSchema >= 3)
    );
    const incomingHasAnyModels = Boolean(
      payload.dailyMap && typeof payload.dailyMap === 'object' &&
      Object.values(payload.dailyMap).some(r => r?.models && typeof r.models === 'object' && Object.keys(r.models).length > 0)
    );
    const todayLocalStr = formatLocalYmd(new Date());
    const newMap = {};
    if (payload.dailyMap && typeof payload.dailyMap === 'object') {
      for (const [dKey, rec] of Object.entries(payload.dailyMap)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dKey) || !rec) continue;
        const recTotal = Number(rec.total) || 0;
        const recInput = Number(rec.input) || 0;
        const recOutput = Number(rec.output) || 0;
        const recCache = Number(rec.cache) || 0;
        let copiedModels = undefined;
        const preservePrevModels = Boolean((isLegacyDowngrade || !incomingHasAnyModels) && prevDailyMap[dKey]?.models && recTotal > 0);
        if (preservePrevModels) {
          const prevRec = prevDailyMap[dKey];
          copiedModels = {};
          let sumM = 0;
          for (const [mk, mv] of Object.entries(prevRec.models)) {
            if (mk === 'unattributed' || !mv || typeof mv !== 'object') continue;
            const mt = Number(mv.total) || 0;
            sumM += mt;
            copiedModels[mk] = {
              input: Number(mv.input) || 0,
              cache: Number(mv.cache) || 0,
              output: Number(mv.output) || 0,
              total: mt,
              steps: Number(mv.steps) || 0
            };
          }
          if (sumM > recTotal && sumM > 0) {
            const ratio = recTotal / sumM;
            for (const mv of Object.values(copiedModels)) {
              mv.input = Math.round(mv.input * ratio);
              mv.cache = Math.round(mv.cache * ratio);
              mv.output = Math.round(mv.output * ratio);
              mv.total = mv.input + mv.cache + mv.output;
            }
          } else if (dKey === todayLocalStr && recTotal > (Number(prevRec.total) || 0) && typeof normalizeModelFamily === 'function') {
            const activeFam = normalizeModelFamily(state.latest?.rawModel || state.latest?.model || '', ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs);
            if (activeFam && activeFam !== 'unattributed') {
              const dInp = Math.max(0, recInput - (Number(prevRec.input) || 0));
              const dCac = Math.max(0, recCache - (Number(prevRec.cache) || 0));
              const dOut = Math.max(0, recOutput - (Number(prevRec.output) || 0));
              const dTot = dInp + dCac + dOut;
              if (dTot > 0 && sumM + dTot <= recTotal) {
                if (!copiedModels[activeFam]) copiedModels[activeFam] = { input: 0, cache: 0, output: 0, total: 0, steps: 0 };
                copiedModels[activeFam].input += dInp;
                copiedModels[activeFam].cache += dCac;
                copiedModels[activeFam].output += dOut;
                copiedModels[activeFam].total += dTot;
                copiedModels[activeFam].steps += Math.max(0, (Number(rec.steps) || 0) - (Number(prevRec.steps) || 0));
              }
            }
          }
        } else if (rec.models && typeof rec.models === 'object' && Object.keys(rec.models).length > 0) {
          copiedModels = {};
          for (const [mk, mv] of Object.entries(rec.models)) {
            if ((isLegacyDowngrade && mk === 'unattributed') || !mv || typeof mv !== 'object') continue;
            copiedModels[mk] = {
              input: Number(mv.input) || 0,
              cache: Number(mv.cache) || 0,
              output: Number(mv.output) || 0,
              total: Number(mv.total) || 0,
              steps: Number(mv.steps) || 0
            };
          }
        }
        newMap[dKey] = {
          total: recTotal,
          input: recInput,
          output: recOutput,
          cache: recCache,
          steps: Number(rec.steps) || 0,
          ...(copiedModels && Object.keys(copiedModels).length > 0 ? { models: copiedModels } : {})
        };
      }
    }
    ANTIGRAVITY_TOKEN_DATA.dailyMap = newMap;
    if (incomingSchema > 0) {
      ANTIGRAVITY_TOKEN_DATA.pricingSchemaVersion = isLegacyDowngrade ? Math.max(prevSchema, 3) : incomingSchema;
    } else if (incomingHasRollups) {
      ANTIGRAVITY_TOKEN_DATA.pricingSchemaVersion = 3;
    }
    if (payload.userTier) ANTIGRAVITY_TOKEN_DATA.userTier = payload.userTier;
    if (Array.isArray(payload.cascadeModelConfigs) && payload.cascadeModelConfigs.length > 0) {
      ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs = payload.cascadeModelConfigs;
    }
    // 子代理 / swarm / btw 主会话归并数据：仅当新载荷携带 sessionRollups 时替换；
    // 热注入 v3 渲染层而主进程仍返回 v2.9 载荷时，保留已有归并数据（与 models 保留策略一致）
    const prevSummary = ANTIGRAVITY_TOKEN_DATA.summary || {};
    if (incomingHasRollups) {
      ANTIGRAVITY_TOKEN_DATA.sessionRollups = payload.sessionRollups;
      ANTIGRAVITY_TOKEN_DATA.childToRoot = (payload.childToRoot && typeof payload.childToRoot === 'object') ? payload.childToRoot : {};
      ANTIGRAVITY_TOKEN_DATA.topSessions = Array.isArray(payload.topSessions) ? payload.topSessions : [];
    }
    const pickCount = (key) => {
      if (incomingHasRollups) {
        const v = Number(payload.summary?.[key]);
        return Number.isFinite(v) && v >= 0 ? v : null;
      }
      const prev = Number(prevSummary[key]);
      return Number.isFinite(prev) && prev >= 0 && prevSummary[key] != null ? prev : null;
    };
    const rootSessionCount = pickCount('rootSessionCount');
    const subagentSessionCount = pickCount('subagentSessionCount');
    const payloadFirstToken = (payload.firstTokenDate && /^\d{4}-\d{2}-\d{2}$/.test(payload.firstTokenDate))
      ? payload.firstTokenDate
      : ((payload.summary?.firstTokenDate && /^\d{4}-\d{2}-\d{2}$/.test(payload.summary.firstTokenDate)) ? payload.summary.firstTokenDate : null);
    const payloadFirstInstall = (payload.firstInstallDate && /^\d{4}-\d{2}-\d{2}$/.test(payload.firstInstallDate))
      ? payload.firstInstallDate
      : ((payload.summary?.firstInstallDate && /^\d{4}-\d{2}-\d{2}$/.test(payload.summary.firstInstallDate)) ? payload.summary.firstInstallDate : null);
    const payloadFirstUse = (payload.firstUseDate && /^\d{4}-\d{2}-\d{2}$/.test(payload.firstUseDate))
      ? payload.firstUseDate
      : ((payload.summary?.firstUseDate && /^\d{4}-\d{2}-\d{2}$/.test(payload.summary.firstUseDate)) ? payload.summary.firstUseDate : null);

    // 重新汇总卡片统计（今日无记录如实显示 0，不拿旧活跃日数据冒充今日）
    const map = ANTIGRAVITY_TOKEN_DATA.dailyMap;
    const keys = Object.keys(map).filter(k => /^\d{4}-\d{2}-\d{2}$/.test(k) && map[k]?.total > 0).sort();
    const earliestMapDate = keys[0] || null;
    const resolvedFirstToken = earliestMapDate
      ? (payloadFirstToken && payloadFirstToken < earliestMapDate ? payloadFirstToken : earliestMapDate)
      : payloadFirstToken;
    const resolvedFirstInstall = payloadFirstInstall || null;
    const resolvedFirstUse = resolvedFirstToken || payloadFirstUse || resolvedFirstInstall || null;

    ANTIGRAVITY_TOKEN_DATA.firstTokenDate = resolvedFirstToken;
    ANTIGRAVITY_TOKEN_DATA.firstInstallDate = resolvedFirstInstall;
    ANTIGRAVITY_TOKEN_DATA.firstUseDate = resolvedFirstUse;
    if (payload.updatedAt) ANTIGRAVITY_TOKEN_DATA.updatedAt = payload.updatedAt;

    const todayStr = formatLocalYmd(new Date());
    const monthPrefix = todayStr.slice(0, 7);
    const yearPrefix = todayStr.slice(0, 4);
    let totalTokens = 0, todayTokens = 0, monthTokens = 0, yearTokens = 0, monthDays = 0;
    let totalInput = 0, totalOutput = 0, totalCache = 0, totalSteps = 0;
    let todayInput = 0, todayOutput = 0, todayCache = 0, todaySteps = 0;
    for (const k of keys) {
      const rec = map[k];
      const t = Number(rec?.total) || 0;
      const inp = Number(rec?.input) || 0;
      const out = Number(rec?.output) || 0;
      const cac = Number(rec?.cache) || 0;
      const stp = Number(rec?.steps) || 0;
      totalTokens += t;
      totalInput += inp;
      totalOutput += out;
      totalCache += cac;
      totalSteps += stp;
      if (k === todayStr) {
        todayTokens += t;
        todayInput += inp;
        todayOutput += out;
        todayCache += cac;
        todaySteps += stp;
      }
      if (k.startsWith(monthPrefix)) {
        monthTokens += t;
        monthDays += 1;
      }
      if (k.startsWith(yearPrefix)) yearTokens += t;
    }
    const latestActiveKey = keys[keys.length - 1] || null;
    const convCount = Number(payload.summary?.totalConversations) || Number(ANTIGRAVITY_TOKEN_DATA.summary?.totalConversations) || keys.length;
    const avgMonth = monthDays > 0 ? Math.round(monthTokens / monthDays) : 0;
    const totalNet = totalInput + totalOutput;
    const totalCachePct = totalTokens > 0 ? Math.round((totalCache / totalTokens) * 100) : 0;
    const todayNet = todayInput + todayOutput;
    const todayCachePct = todayTokens > 0 ? Math.round((todayCache / todayTokens) * 100) : 0;

    ANTIGRAVITY_TOKEN_DATA.summary = {
      grandTotalTokens: totalTokens,
      totalTokens,
      totalInputTokens: totalInput,
      totalOutputTokens: totalOutput,
      totalCacheTokens: totalCache,
      netTokens: totalNet,
      cacheTokens: totalCache,
      cacheRatio: totalTokens > 0 ? Number(((totalCache / totalTokens) * 100).toFixed(1)) : 0,
      todayTokens,
      todayInputTokens: todayInput,
      todayOutputTokens: todayOutput,
      todayCacheTokens: todayCache,
      todaySteps,
      todayNetTokens: todayNet,
      todayCacheRatio: todayTokens > 0 ? Number(((todayCache / todayTokens) * 100).toFixed(1)) : 0,
      monthTokens,
      yearTokens,
      totalSteps,
      totalDays: keys.length,
      activeDaysCount: keys.length,
      totalConversations: convCount,
      ...(rootSessionCount != null ? { rootSessionCount } : {}),
      ...(subagentSessionCount != null ? { subagentSessionCount } : {}),
      firstTokenDate: resolvedFirstToken,
      firstInstallDate: resolvedFirstInstall,
      firstUseDate: resolvedFirstUse
    };

    const fmtCardM = v => {
      const n = Number(v) || 0;
      if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
      if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
      if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
      return String(n);
    };
    const badgeAmt = el('token-amount');
    const badgeExtra = el('token-hover-extra');
    const overAmt = el('overflow-tokens-val');
    if (badgeAmt) badgeAmt.textContent = fmtCardM(totalTokens);
    if (badgeExtra) badgeExtra.textContent = `· 今日 ${fmtCardM(todayTokens)}`;
    if (overAmt) overAmt.textContent = fmtCardM(totalTokens);

    const tTotalVal = el('t-total-val');
    const tTotalSub = el('t-total-sub');
    const tTodayVal = el('t-today-val');
    const tTodaySub = el('t-today-sub');
    const tMonthVal = el('t-month-val');
    const tMonthSub = el('t-month-sub');
    const tYearVal = el('t-year-val');
    const tYearSub = el('t-year-sub');

    if (tTotalVal) tTotalVal.textContent = fmtCardM(totalTokens);
    if (tTotalSub) tTotalSub.textContent = `净消耗 ${fmtCardM(totalNet)} · 缓存复用 ${totalCachePct}%`;
    if (tTodayVal) tTodayVal.textContent = fmtCardM(todayTokens);
    if (tTodaySub) {
      if (todayTokens > 0) {
        tTodaySub.textContent = `${todaySteps} 步请求 · 净 ${fmtCardM(todayNet)} · 缓存 ${todayCachePct}%`;
      } else if (latestActiveKey && latestActiveKey !== todayStr) {
        tTodaySub.textContent = `0 步请求 · 最近活跃 ${latestActiveKey.slice(5)}`;
      } else {
        tTodaySub.textContent = '0 步请求 · 今日暂无记录';
      }
    }
    if (tMonthVal) tMonthVal.textContent = fmtCardM(monthTokens);
    if (tMonthSub) tMonthSub.textContent = `日均约 ${fmtCardM(avgMonth)}`;
    const sessionCountText = rootSessionCount != null
      ? `${rootSessionCount} 主会话${subagentSessionCount ? ` · ${subagentSessionCount} 子代理` : ''}`
      : `${convCount} 会话`;
    // 使用未满一年时「年度使用」与「全量累计」相同 → 第 4 张卡改为「活跃日均」
    tokenCardMode = (keys.length > 0 && yearTokens === totalTokens) ? 'activeAvg' : 'year';
    const tYearLbl = el('t-year-lbl');
    if (tokenCardMode === 'activeAvg') {
      const activeAvg = keys.length > 0 ? Math.round(totalTokens / keys.length) : 0;
      if (tYearLbl) tYearLbl.textContent = '活跃日均';
      if (tYearVal) tYearVal.textContent = fmtCardM(activeAvg);
      if (tYearSub) tYearSub.textContent = `${keys.length} 天活动 · ${sessionCountText}`;
    } else {
      if (tYearLbl) tYearLbl.textContent = '年度使用';
      if (tYearVal) tYearVal.textContent = fmtCardM(yearTokens);
      if (tYearSub) tYearSub.textContent = `${keys.length} 天活动记录 · ${sessionCountText}`;
    }

    updateTokenCardsCosts();
    renderTopSessions();
    computeTimelineWindow();
    renderActiveHeatView(true);
    hasConfirmedTokenHistory = true;
    reconcileActiveApiKeySpend();
    renderQuotaCapsuleAndPanel(false);
    if (state.route) render();
    return true;
  }

  // =========================================================================
  // 模块 4.5: 弹药余量槽（订阅 5h/7d 配额 ⇄ 按唯一轮次精准倒扣的 API Key 账本 & 加密通道切换）
  // =========================================================================
  const APIKEY_LEDGER_STORAGE_KEY = 'ag_apikey_ledgers_v3';
  const ACCOUNT_QUOTA_STORAGE_KEY = 'ag_account_quotas_v1';
  let hasConfirmedTokenHistory = false;
  let apiKeyLedgerStore = typeof normalizeApiKeyLedgerStore === 'function'
    ? normalizeApiKeyLedgerStore(null)
    : { lastActiveMode: '', slots: {} };
  let accountQuotaStore = typeof normalizeAccountQuotaStore === 'function'
    ? normalizeAccountQuotaStore(null)
    : { version: 1, accounts: {} };

  function normalizeEmailSafe(raw) {
    if (typeof sanitizeAccountEmail === 'function') return sanitizeAccountEmail(raw);
    const s = String(raw || '').trim().toLowerCase();
    return s && s.includes('@') && s.length <= 160 && !/\s/.test(s) ? s : '';
  }

  function normalizeLoadedAccountQuotas(rawObj) {
    if (typeof normalizeAccountQuotaStore === 'function') {
      return normalizeAccountQuotaStore(rawObj);
    }
    if (!rawObj || typeof rawObj !== 'object') return { version: 1, accounts: {} };
    return {
      version: 1,
      accounts: rawObj.accounts && typeof rawObj.accounts === 'object' ? { ...rawObj.accounts } : {}
    };
  }

  function persistLocalFallbackAccountQuotas() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ACCOUNT_QUOTA_STORAGE_KEY, JSON.stringify(accountQuotaStore));
      }
    } catch {}
  }

  function adoptAuthoritativeAccountQuotas(rawStore) {
    if (!rawStore || typeof rawStore !== 'object') return;
    accountQuotaStore = normalizeLoadedAccountQuotas(rawStore);
    persistLocalFallbackAccountQuotas();
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const rawAq = localStorage.getItem(ACCOUNT_QUOTA_STORAGE_KEY);
      if (rawAq) {
        accountQuotaStore = normalizeLoadedAccountQuotas(JSON.parse(rawAq));
      }
    }
  } catch {}

  function hasMainProcessLedgerAuthority() {
    return typeof window !== 'undefined' && typeof window.contextMeterAPI?.anchorApiKeyLedger === 'function';
  }

  function hasMainProcessTeamAuthority() {
    return Boolean(
      quotaHostState.teamLedgerSupported &&
      typeof window !== 'undefined' &&
      typeof window.contextMeterAPI?.configureTeamLedger === 'function'
    );
  }

  function isTeamHotReloadPendingRestart() {
    return Boolean(
      typeof window !== 'undefined' &&
      typeof window.contextMeterAPI?.getQuotaStatus === 'function' &&
      !hasMainProcessTeamAuthority()
    );
  }

  function normalizeLoadedLedgerStore(rawObj) {
    if (typeof normalizeApiKeyLedgerStore === 'function') {
      return normalizeApiKeyLedgerStore(rawObj);
    }
    if (!rawObj || typeof rawObj !== 'object') return { lastActiveMode: '', slots: {} };
    if (rawObj.slots && typeof rawObj.slots === 'object') {
      return {
        lastActiveMode: typeof rawObj.lastActiveMode === 'string' ? rawObj.lastActiveMode : '',
        slots: { ...rawObj.slots }
      };
    }
    return { lastActiveMode: '', slots: { ...rawObj } };
  }

  function adoptAuthoritativeLedgerStore(rawStore) {
    if (!rawStore || typeof rawStore !== 'object') return;
    apiKeyLedgerStore = normalizeLoadedLedgerStore(rawStore);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(APIKEY_LEDGER_STORAGE_KEY, JSON.stringify(apiKeyLedgerStore));
      }
    } catch {}
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(APIKEY_LEDGER_STORAGE_KEY) ||
        localStorage.getItem('ag_apikey_ledgers_v2') ||
        localStorage.getItem('ag_apikey_ledgers_v1');
      if (raw) {
        apiKeyLedgerStore = normalizeLoadedLedgerStore(JSON.parse(raw));
      }
    }
  } catch {}

  function isLegacyPreloadMainProcess() {
    return typeof window !== 'undefined' &&
      typeof window.contextMeterAPI?.getTokenHistory === 'function' &&
      !hasMainProcessLedgerAuthority();
  }

  function persistLocalFallbackLedgers() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(APIKEY_LEDGER_STORAGE_KEY, JSON.stringify(apiKeyLedgerStore));
      }
    } catch {}
    if (isLegacyPreloadMainProcess() && typeof window.contextMeterAPI?.saveApiKeyLedgers === 'function') {
      try { void window.contextMeterAPI.saveApiKeyLedgers(apiKeyLedgerStore); } catch {}
    }
  }

  const quotaHostState = {
    loaded: false,
    busy: false,
    lastSyncAt: 0,
    teamLedgerSupported: false,
    apiKeyStatus: null,
    runningSlot: null,
    quotaSummary: null,
    userTier: null,
    accountEmail: '',
    accountDomain: '',
    error: ''
  };
  const vaultState = {
    loaded: false,
    busy: false,
    relaunching: false,
    encryptionAvailable: false,
    selectedVaultId: '',
    readError: '',
    items: [],
    pendingDeleteId: '',
    pendingDeleteTimer: null,
    pendingAccountDeleteKey: '',
    pendingAccountDeleteTimer: null,
    statusText: '',
    statusTone: ''
  };
  let formBoundSlotId = '';
  let lastExhaustedStepStamp = '';
  let pendingTeamExhaustion = null;
  let lastQuotaPillWideText = '';
  let lastQuotaPillCompactText = '';

  function getActiveTeamProfile() {
    if (typeof resolveManagedTeamProfile !== 'function') return { active: false };
    const tp = resolveManagedTeamProfile({
      apiKeyStatus: getRunningApiKeyStatusForFallback(),
      quotaSummary: quotaHostState.quotaSummary,
      userTier: quotaHostState.userTier || ANTIGRAVITY_TOKEN_DATA.userTier,
      accountEmail: quotaHostState.accountEmail,
      accountDomain: quotaHostState.accountDomain,
      cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs,
      currentModel: state.latest?.rawModel || state.latest?.model || '',
      nowMs: Date.now()
    });
    if (tp?.active && tp.email && typeof migrateLegacyTeamDomainSlot === 'function' && !hasMainProcessTeamAuthority()) {
      const mig = migrateLegacyTeamDomainSlot(apiKeyLedgerStore, tp);
      if (mig?.mutated) {
        apiKeyLedgerStore = mig.store;
        persistLocalFallbackLedgers();
      }
    }
    return tp;
  }

  function isManagedTeamActiveNow() {
    return Boolean(!quotaHostState.apiKeyStatus?.active && getActiveTeamProfile()?.active);
  }

  function getActiveApiKeySlot() {
    if (quotaHostState.runningSlot && quotaHostState.runningSlot.active && quotaHostState.runningSlot.slotId) {
      return {
        slotId: quotaHostState.runningSlot.slotId,
        suffix: quotaHostState.runningSlot.savedKeySuffix || '',
        displayMask: quotaHostState.runningSlot.displayMask || (quotaHostState.runningSlot.savedKeySuffix ? `•••${quotaHostState.runningSlot.savedKeySuffix}` : '当前 Key')
      };
    }
    if (typeof resolveApiKeySlotId === 'function') {
      return resolveApiKeySlotId(quotaHostState.apiKeyStatus);
    }
    return { slotId: 'default', suffix: '', displayMask: '当前 Key' };
  }

  function getRunningApiKeyStatusForFallback() {
    const ak = quotaHostState.apiKeyStatus;
    if (!ak || ak.statusUnknown) return ak;
    if (quotaHostState.runningSlot) {
      return {
        ...ak,
        active: Boolean(quotaHostState.runningSlot.active),
        savedKeyLength: quotaHostState.runningSlot.savedKeyLength || 0,
        savedKeySuffix: quotaHostState.runningSlot.savedKeySuffix || ''
      };
    }
    return ak;
  }

  function normalizeSessionCheckpointStep(cp, scannedDates = null, fallbackDateKey = '') {
    if (!cp || typeof cp !== 'object') return null;
    const stepIndex = Number(cp.stepIndex ?? cp.step_index);
    if (!Number.isFinite(stepIndex) || stepIndex < 0) return null;
    const inp = Math.max(0, Number(cp.inputTokens ?? cp.input) || 0);
    const cac = Math.max(0, Number(cp.cacheReadTokens ?? cp.cache) || 0);
    const out = Math.max(0, Number(cp.outputTokens ?? cp.output) || 0);
    if (inp + cac + out <= 0) return null;
    const rid = String(cp.rid || `cp:${stepIndex}`).trim() || `cp:${stepIndex}`;
    const rawModel = String(cp.model ?? cp.rawModel ?? '').trim();
    const rawTs = Number(cp.createdAtMs ?? cp.stepTimestampMs);
    const createdAtMs = Number.isFinite(rawTs) && rawTs > 0 ? Math.round(rawTs) : 0;
    let dateKey = (typeof cp.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(cp.dateKey))
      ? cp.dateKey
      : '';
    if (!dateKey && createdAtMs > 0) {
      const dt = new Date(createdAtMs);
      if (!Number.isNaN(dt.getTime())) dateKey = formatLocalYmd(dt);
    }
    if (!dateKey && scannedDates && typeof scannedDates === 'object') {
      const mapped = scannedDates[`step:${stepIndex}`];
      if (typeof mapped === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(mapped)) {
        dateKey = mapped;
      }
    }
    return {
      stepIndex,
      rid,
      rawModel,
      input: inp,
      cache: cac,
      output: out,
      createdAtMs,
      dateKey: dateKey || fallbackDateKey || formatLocalYmd(new Date()),
      isCheckpoint: true
    };
  }

  function buildSessionBillingTurns(d) {
    let plannerTurns = Array.from(state.sessionSteps.values()).sort((a, b) => a.absIdx - b.absIdx);
    if (plannerTurns.length === 0 && d && (d.input > 0 || d.output > 0)) {
      const uncached = Math.max(0, (Number(d.input) || 0) - (Number(d.cached) || 0));
      plannerTurns = [{
        absIdx: 0,
        stepIdx0: d.lastStepIndex != null && Number.isFinite(Number(d.lastStepIndex)) ? Number(d.lastStepIndex) : null,
        stepIdxMax: d.lastStepIndex != null && Number.isFinite(Number(d.lastStepIndex)) ? Number(d.lastStepIndex) : null,
        rid: '',
        rawModel: d.rawModel || d.model || '',
        input: uncached,
        cache: Number(d.cached) || 0,
        output: Number(d.output) || 0,
        createdAtMs: Number(d.stepTimestampMs) > 0 ? Math.round(Number(d.stepTimestampMs)) : 0,
        dateKey: formatLocalYmd(new Date())
      }];
    }

    const plannerRids = new Set();
    for (let i = 0; i < plannerTurns.length; i++) {
      if (plannerTurns[i]?.rid) plannerRids.add(plannerTurns[i].rid);
    }

    const prunedBound = state.rewindPrunedStepIdx;
    const checkpointTurns = [];
    for (const cp of state.sessionCheckpointSteps.values()) {
      if (!cp) continue;
      if (cp.rid && plannerRids.has(cp.rid)) continue;
      if (prunedBound != null && cp.stepIndex >= prunedBound) continue;
      checkpointTurns.push(cp);
    }
    if (checkpointTurns.length === 0) {
      return plannerTurns;
    }
    checkpointTurns.sort((a, b) => a.stepIndex - b.stepIndex);
    if (plannerTurns.length === 0) {
      return checkpointTurns.map((cp, idx) => ({ ...cp, absIdx: idx }));
    }

    const merged = [];
    let pi = 0;
    let ci = 0;
    const session = state.scan?.session || null;
    while (pi < plannerTurns.length && ci < checkpointTurns.length) {
      const p = plannerTurns[pi];
      const c = checkpointTurns[ci];
      const pStep = p.stepIdxMax != null && Number.isFinite(Number(p.stepIdxMax))
        ? Number(p.stepIdxMax)
        : (p.stepIdx0 != null && Number.isFinite(Number(p.stepIdx0)) ? Number(p.stepIdx0) : null);
      let takeCheckpointFirst = false;
      if (pStep !== null) {
        takeCheckpointFirst = c.stepIndex <= pStep;
      } else if (Number(p.createdAtMs) > 0 && Number(c.createdAtMs) > 0) {
        takeCheckpointFirst = c.createdAtMs <= p.createdAtMs;
      } else {
        const isTrailingCompaction = Boolean(
          session &&
          session.hasPostCheckpointPlannerTurn === false &&
          Number(session.lastCheckpointStepIdx) >= 0 &&
          c.stepIndex <= Number(session.lastCheckpointStepIdx)
        );
        takeCheckpointFirst = !isTrailingCompaction;
      }
      if (takeCheckpointFirst) {
        merged.push(c);
        ci++;
      } else {
        merged.push(p);
        pi++;
      }
    }
    while (pi < plannerTurns.length) merged.push(plannerTurns[pi++]);
    while (ci < checkpointTurns.length) merged.push(checkpointTurns[ci++]);
    return merged.map((t, idx) => ({ ...t, absIdx: idx }));
  }

  function collectCurrentSessionBaselineTurnKeys() {
    if (!state.route || (state.sessionSteps.size === 0 && state.sessionCheckpointSteps.size === 0)) return [];
    const todayStr = formatLocalYmd(new Date());
    const keys = [];
    const seen = new Set();
    for (const step of state.sessionSteps.values()) {
      if (!step) continue;
      if (step.dateKey && step.dateKey < todayStr) continue;
      const rid = String(step.rid || '').trim();
      if (!rid) continue;
      const tk = `${state.route}:${rid}`;
      if (!seen.has(tk)) {
        seen.add(tk);
        keys.push(tk);
      }
    }
    for (const cp of state.sessionCheckpointSteps.values()) {
      if (!cp) continue;
      if (cp.dateKey && cp.dateKey < todayStr) continue;
      const rid = String(cp.rid || '').trim();
      if (!rid) continue;
      const tk = `${state.route}:${rid}`;
      if (!seen.has(tk)) {
        seen.add(tk);
        keys.push(tk);
      }
    }
    return keys;
  }

  function buildLocalLiveTurns(convId, rows) {
    if (!convId || !Array.isArray(rows) || rows.length === 0) return [];
    if (typeof calculateTurnCost !== 'function') return [];
    const todayStr = formatLocalYmd(new Date());
    const configs = ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs || [];
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r || typeof r !== 'object') continue;
      const rid = String(r.rid || '').trim();
      const rawModel = String(r.rawModel ?? r.model ?? '').trim();
      if (!rid || !rawModel) continue;
      if (typeof isGeminiApiKeyModel === 'function' && !isGeminiApiKeyModel(rawModel, configs)) continue;
      const inp = Math.max(0, Number(r.input ?? r.inputTokens) || 0);
      const cac = Math.max(0, Number(r.cache ?? r.cacheReadTokens) || 0);
      const outTok = Math.max(0, Number(r.output ?? r.outputTokens) || 0);
      if (inp + cac + outTok <= 0) continue;
      const rawTs = Number(r.stepTimestampMs ?? r.createdAtMs);
      const tsMs = Number.isFinite(rawTs) && rawTs > 0 ? Math.round(rawTs) : 0;
      const dk = /^\d{4}-\d{2}-\d{2}$/.test(String(r.dateKey || ''))
        ? String(r.dateKey)
        : (tsMs > 0 ? formatLocalYmd(new Date(tsMs)) : todayStr);
      const actualCalc = calculateTurnCost(
        { rawModel, input: inp, cache: cac, output: outTok, dateKey: dk },
        { pricingMode: 'actual', cascadeModelConfigs: configs }
      );
      const stdCalc = calculateTurnCost(
        { rawModel, input: inp, cache: cac, output: outTok, dateKey: dk },
        { pricingMode: 'standard', cascadeModelConfigs: configs }
      );
      if (actualCalc.costUSD >= 0) {
        out.push(
          tsMs > 0
            ? [`${convId}:${rid}`, dk, actualCalc.costUSD, stdCalc.modelKey || '', stdCalc.costUSD, tsMs]
            : [`${convId}:${rid}`, dk, actualCalc.costUSD, stdCalc.modelKey || '', stdCalc.costUSD]
        );
      }
    }
    return out;
  }

  function reconcileLegacyHotUpdateHistorySpend(runningAk) {
    // Hot-update compatibility: renderer updated before Electron restart while main process still runs old preload without v3 ledger IPC.
    // Uses its own Gemini-only cursor fields so it never compares Gemini-only actual spend against an old all-model standard cursorCostUSD.
    if (!runningAk || runningAk.statusUnknown || !runningAk.active || !hasConfirmedTokenHistory) return false;
    if (typeof computeGeminiActualCostSinceDate !== 'function') return false;
    const slot = getActiveApiKeySlot();
    const modeTag = `apikey:${slot.slotId}`;
    const entry = apiKeyLedgerStore.slots[slot.slotId];
    if (!entry || entry.anchorBalanceUSD == null || !Number.isFinite(Number(entry.anchorBalanceUSD))) return false;
    const todayStr = formatLocalYmd(new Date());
    const since = entry.legacyGeminiCursorDate || entry.windowStartDate || entry.anchorDate || todayStr;
    const diskGeminiCost = Number(computeGeminiActualCostSinceDate(ANTIGRAVITY_TOKEN_DATA.dailyMap, since, {
      cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs
    }).toFixed(6));
    let mutated = false;
    if (entry.pendingBaseline || (apiKeyLedgerStore.lastActiveMode && apiKeyLedgerStore.lastActiveMode !== modeTag)) {
      entry.legacyGeminiCursorDate = todayStr;
      entry.legacyGeminiCursorCostUSD = Number(computeGeminiActualCostSinceDate(ANTIGRAVITY_TOKEN_DATA.dailyMap, todayStr, {
        cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs
      }).toFixed(6));
      entry.pendingBaseline = false;
      apiKeyLedgerStore.lastActiveMode = modeTag;
      mutated = true;
    } else if (typeof entry.legacyGeminiCursorCostUSD !== 'number' || !Number.isFinite(entry.legacyGeminiCursorCostUSD)) {
      entry.legacyGeminiCursorDate = since;
      entry.legacyGeminiCursorCostUSD = diskGeminiCost;
      mutated = true;
    } else if (diskGeminiCost > entry.legacyGeminiCursorCostUSD + 1e-6) {
      const baseSpent = Math.max(0, Number(entry.spentUSD) || 0);
      entry.spentUSD = Number((baseSpent + (diskGeminiCost - entry.legacyGeminiCursorCostUSD)).toFixed(6));
      entry.legacyGeminiCursorCostUSD = diskGeminiCost;
      mutated = true;
    }
    if (apiKeyLedgerStore.lastActiveMode !== modeTag) {
      apiKeyLedgerStore.lastActiveMode = modeTag;
      mutated = true;
    }
    if (mutated) persistLocalFallbackLedgers();
    return mutated;
  }

  function reconcileActiveApiKeySpend(liveTurns = []) {
    if (!quotaHostState.loaded || quotaHostState.apiKeyStatus?.statusUnknown) return;
    const runningAk = getRunningApiKeyStatusForFallback();
    const teamProfile = getActiveTeamProfile();
    if (runningAk?.active && hasMainProcessLedgerAuthority()) return;
    if (!runningAk?.active && teamProfile?.active && (hasMainProcessTeamAuthority() || isTeamHotReloadPendingRestart())) return;
    if (!runningAk?.active && !teamProfile?.active && hasMainProcessLedgerAuthority()) return;

    if (isLegacyPreloadMainProcess() && runningAk?.active) {
      reconcileLegacyHotUpdateHistorySpend(runningAk);
      return;
    }
    if (typeof reconcileApiKeyLedgerStore !== 'function') return;
    const todayStr = formatLocalYmd(new Date());
    const res = reconcileApiKeyLedgerStore(apiKeyLedgerStore, {
      apiKeyStatus: runningAk || { active: false },
      teamProfile,
      cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs,
      turns: [],
      turnsReady: false,
      liveTurns: Array.isArray(liveTurns) ? liveTurns : [],
      todayKey: todayStr,
      nowMs: Date.now()
    });
    if (res.mutated) {
      apiKeyLedgerStore = res.store;
      persistLocalFallbackLedgers();
    }
  }

  async function reportNewLiveApiKeyTurns(convId, rows) {
    if (!convId || !Array.isArray(rows) || rows.length === 0) return;
    const isAk = Boolean(quotaHostState.apiKeyStatus?.active);
    const isTeam = !isAk && isManagedTeamActiveNow();
    if (!isAk && !isTeam) return;
    const useMainIpc = (isAk && hasMainProcessLedgerAuthority()) || (isTeam && hasMainProcessTeamAuthority());
    if (useMainIpc && typeof window.contextMeterAPI?.reportLiveGeminiTurns === 'function') {
      try {
        const res = await window.contextMeterAPI.reportLiveGeminiTurns(convId, rows);
        if (res?.ok && res.store) {
          adoptAuthoritativeLedgerStore(res.store);
          renderQuotaCapsuleAndPanel(false);
        }
      } catch {}
      return;
    }
    const liveTurns = buildLocalLiveTurns(convId, rows);
    if (liveTurns.length > 0) {
      reconcileActiveApiKeySpend(liveTurns);
      renderQuotaCapsuleAndPanel(false);
    }
  }

  function populateApiKeyInputsFromActiveSlot() {
    const slot = getActiveApiKeySlot();
    formBoundSlotId = slot.slotId;
    const entry = apiKeyLedgerStore.slots[slot.slotId] || null;
    const bInput = el('ak-input-balance');
    const wInput = el('ak-input-warn');
    if (bInput) {
      bInput.value = (entry && entry.anchorBalanceUSD != null && Number.isFinite(Number(entry.anchorBalanceUSD)))
        ? String(entry.anchorBalanceUSD)
        : '';
    }
    if (wInput) {
      wInput.value = (entry && entry.warnThresholdUSD != null && Number.isFinite(Number(entry.warnThresholdUSD)))
        ? String(entry.warnThresholdUSD)
        : '15';
    }
  }

  function saveApiKeyAnchorValue(balanceValue, warnValue) {
    const slot = getActiveApiKeySlot();
    const cleanBalStr = String(balanceValue ?? '').trim();
    if (!cleanBalStr || !Number.isFinite(Number(cleanBalStr))) {
      return false;
    }
    const anchorBalanceUSD = Number(Number(cleanBalStr).toFixed(4));
    const cleanWarnStr = String(warnValue ?? '').trim();
    const warnThresholdUSD = (cleanWarnStr !== '' && Number.isFinite(Number(cleanWarnStr)))
      ? Math.max(0, Number(Number(cleanWarnStr).toFixed(2)))
      : 15;
    const extraBaselineTurnKeys = collectCurrentSessionBaselineTurnKeys();

    if (hasMainProcessLedgerAuthority()) {
      void (async () => {
        try {
          const res = await window.contextMeterAPI.anchorApiKeyLedger({
            slotId: slot.slotId,
            anchorBalanceUSD,
            warnThresholdUSD,
            extraBaselineTurnKeys
          });
          if (res?.ok && res.store) {
            adoptAuthoritativeLedgerStore(res.store);
            populateApiKeyInputsFromActiveSlot();
            renderQuotaCapsuleAndPanel(true);
          }
        } catch {}
      })();
      return true;
    }

    const todayStr = formatLocalYmd(new Date());
    if (typeof anchorApiKeyLedgerSlot === 'function') {
      const res = anchorApiKeyLedgerSlot(apiKeyLedgerStore, {
        slotId: slot.slotId,
        anchorBalanceUSD,
        warnThresholdUSD,
        turns: [],
        turnsReady: true,
        extraBaselineTurnKeys,
        isActiveSlot: Boolean(quotaHostState.apiKeyStatus?.active),
        todayKey: todayStr,
        nowMs: Date.now()
      });
      if (res.mutated) apiKeyLedgerStore = res.store;
    }
    persistLocalFallbackLedgers();
    populateApiKeyInputsFromActiveSlot();
    renderQuotaCapsuleAndPanel(true);
    return true;
  }

  function saveApiKeyAnchorFromForm() {
    const bInput = el('ak-input-balance');
    const wInput = el('ak-input-warn');
    const rawBal = String(bInput?.value ?? '').trim();
    if (bInput?.validity?.badInput || !rawBal || !Number.isFinite(Number(rawBal))) {
      const calibMeta = el('ak-calib-meta');
      if (calibMeta) {
        calibMeta.textContent = '请输入有效的数字金额；如需清除已存定锚请点击「清空基准」。';
      }
      return false;
    }
    return saveApiKeyAnchorValue(rawBal, wInput?.value ?? '15');
  }

  function clearActiveApiKeyAnchor() {
    const slot = getActiveApiKeySlot();
    if (hasMainProcessLedgerAuthority() && typeof window.contextMeterAPI?.clearApiKeyLedger === 'function') {
      void (async () => {
        try {
          const res = await window.contextMeterAPI.clearApiKeyLedger(slot.slotId);
          if (res?.ok && res.store) {
            adoptAuthoritativeLedgerStore(res.store);
            populateApiKeyInputsFromActiveSlot();
            renderQuotaCapsuleAndPanel(true);
          }
        } catch {}
      })();
      return;
    }
    const prevHidden = Boolean(apiKeyLedgerStore.slots[slot.slotId]?.hidden);
    if (prevHidden) {
      apiKeyLedgerStore.slots[slot.slotId] = { hidden: true };
    } else {
      delete apiKeyLedgerStore.slots[slot.slotId];
    }
    persistLocalFallbackLedgers();
    populateApiKeyInputsFromActiveSlot();
    renderQuotaCapsuleAndPanel(true);
  }

  function setActiveApiKeyHidden(hidden) {
    const slot = getActiveApiKeySlot();
    if (hasMainProcessLedgerAuthority() && typeof window.contextMeterAPI?.setApiKeyLedgerHidden === 'function') {
      void (async () => {
        try {
          const res = await window.contextMeterAPI.setApiKeyLedgerHidden(slot.slotId, Boolean(hidden));
          if (res?.ok && res.store) {
            adoptAuthoritativeLedgerStore(res.store);
            renderQuotaCapsuleAndPanel(true);
          }
        } catch {}
      })();
      return;
    }
    const cur = apiKeyLedgerStore.slots[slot.slotId] || {};
    apiKeyLedgerStore.slots[slot.slotId] = { ...cur, hidden: Boolean(hidden) };
    persistLocalFallbackLedgers();
    renderQuotaCapsuleAndPanel(true);
  }

  function populateTeamInputsFromActiveSlot(teamProfile = null) {
    const tp = teamProfile || getActiveTeamProfile();
    if (!tp || !tp.active || !tp.slotId) return;
    formBoundSlotId = tp.slotId;
    const entry = apiKeyLedgerStore.slots[tp.slotId] || null;
    const capIn = el('tm-input-cap');
    const warnIn = el('tm-input-warn-pct');
    if (capIn) {
      if (entry?.capCleared) {
        capIn.value = '';
      } else if (entry && entry.weeklyCapUSD != null && Number.isFinite(Number(entry.weeklyCapUSD))) {
        capIn.value = String(entry.weeklyCapUSD);
      } else {
        capIn.value = String(tp.defaultCapUSD || 600);
      }
    }
    if (warnIn) {
      warnIn.value = (entry && entry.warnRemainingPct != null && Number.isFinite(Number(entry.warnRemainingPct)))
        ? String(entry.warnRemainingPct)
        : '20';
    }
  }

  async function applyTeamConfigMutation(patch) {
    const tp = getActiveTeamProfile();
    if (!tp || !tp.active || tp.identityPending || !tp.slotId) return false;
    if (isTeamHotReloadPendingRestart()) return false;
    if (hasMainProcessTeamAuthority()) {
      try {
        const res = await window.contextMeterAPI.configureTeamLedger({
          slotId: tp.slotId,
          ...patch
        });
        if (res?.ok && res.store) {
          adoptAuthoritativeLedgerStore(res.store);
          populateTeamInputsFromActiveSlot(tp);
          renderQuotaCapsuleAndPanel(true);
          return true;
        }
        if (res?.error) {
          const metaEl = el('tm-breakdown-meta');
          if (metaEl) metaEl.textContent = res.error;
        }
      } catch {}
      return false;
    }
    if (typeof configureTeamLedgerSlot === 'function') {
      const todayStr = formatLocalYmd(new Date());
      const res = configureTeamLedgerSlot(apiKeyLedgerStore, {
        slotId: tp.slotId,
        accountEmail: tp.email || '',
        accountDomain: tp.domain || '',
        tierName: tp.tierName || '',
        ...patch,
        turns: [],
        turnsReady: true,
        isActiveSlot: true,
        todayKey: todayStr,
        nowMs: Date.now(),
        cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs
      });
      if (res.mutated) {
        apiKeyLedgerStore = res.store;
        persistLocalFallbackLedgers();
      }
      populateTeamInputsFromActiveSlot(tp);
      renderQuotaCapsuleAndPanel(true);
      return true;
    }
    return false;
  }

  function saveTeamSettingsFromForm() {
    const capIn = el('tm-input-cap');
    const warnIn = el('tm-input-warn-pct');
    const rawCap = String(capIn?.value ?? '').trim();
    if (capIn?.validity?.badInput || (rawCap !== '' && (!Number.isFinite(Number(rawCap)) || Number(rawCap) <= 0))) {
      const metaEl = el('tm-breakdown-meta');
      if (metaEl) metaEl.textContent = '请输入大于 0 的周基准池金额，或留空后保存切换为「仅计已用」。';
      return false;
    }
    const rawWarn = String(warnIn?.value ?? '').trim();
    const warnRemainingPct = (rawWarn !== '' && Number.isFinite(Number(rawWarn)))
      ? Math.max(1, Math.min(95, Math.round(Number(rawWarn))))
      : 20;
    if (rawCap === '') {
      return applyTeamConfigMutation({ capCleared: true, weeklyCapUSD: null, warnRemainingPct });
    }
    return applyTeamConfigMutation({ capCleared: false, weeklyCapUSD: Number(Number(rawCap).toFixed(2)), warnRemainingPct });
  }

  function setTeamCarbonWeight(weight) {
    const w = Number(weight) === 3 ? 3 : 1;
    return applyTeamConfigMutation({ carbonWeight: w });
  }

  function resetActiveTeamCycle() {
    pendingTeamExhaustion = null;
    const extraBaselineTurnKeys = collectCurrentSessionBaselineTurnKeys();
    return applyTeamConfigMutation({
      resetCycle: true,
      extraBaselineTurnKeys
    });
  }

  function setActiveTeamHidden(hidden) {
    const tp = getActiveTeamProfile();
    if (!tp || !tp.active || !tp.slotId) return;
    if (hasMainProcessTeamAuthority() && typeof window.contextMeterAPI?.setApiKeyLedgerHidden === 'function') {
      void (async () => {
        try {
          const res = await window.contextMeterAPI.setApiKeyLedgerHidden(tp.slotId, Boolean(hidden));
          if (res?.ok && res.store) {
            adoptAuthoritativeLedgerStore(res.store);
            renderQuotaCapsuleAndPanel(true);
          }
        } catch {}
      })();
      return;
    }
    void applyTeamConfigMutation({ hidden: Boolean(hidden) });
  }

  function maybeRecordTeamExhaustionSnapshot(convId, latestSummary, candidateObservedAt = Date.now()) {
    if (!convId || !latestSummary || latestSummary.status !== 'quota_exhausted') return;
    if (isTeamHotReloadPendingRestart()) return;
    const tp = getActiveTeamProfile();
    if (!tp || !tp.active || tp.identityPending || !tp.slotId) return;
    // Require `ownRawModel` directly from the failing row (never inherited from `previousValidContext`).
    const ownRaw = String(latestSummary.ownRawModel || '').trim();
    if (!ownRaw || (typeof isGeminiApiKeyModel === 'function' && !isGeminiApiKeyModel(ownRaw, ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs))) {
      return;
    }
    const slotEntry = apiKeyLedgerStore?.slots?.[tp.slotId] || null;
    const cycleResetAt = Number(slotEntry?.cycleResetAt) || 0;
    const stepTsMs = (latestSummary.stepTimestampMs != null && Number.isFinite(Number(latestSummary.stepTimestampMs)))
      ? Number(latestSummary.stepTimestampMs)
      : null;
    if (cycleResetAt > 0) {
      if (stepTsMs !== null && stepTsMs <= cycleResetAt) return;
      if (stepTsMs === null && candidateObservedAt <= cycleResetAt) return;
    }
    const stepKey = `${convId}:${latestSummary.lastStepIndex ?? 'last'}:${cycleResetAt}`;
    if (stepKey === lastExhaustedStepStamp) return;
    lastExhaustedStepStamp = stepKey;
    const modelName = ownRaw.slice(0, 64);
    if (hasMainProcessTeamAuthority() && typeof window.contextMeterAPI?.recordTeamExhausted === 'function') {
      void (async () => {
        try {
          const res = await window.contextMeterAPI.recordTeamExhausted({
            slotId: tp.slotId,
            model: modelName,
            observedAt: candidateObservedAt,
            ...(stepTsMs !== null ? { stepTimestampMs: stepTsMs } : {})
          });
          if (res?.ok && res.store) {
            adoptAuthoritativeLedgerStore(res.store);
            renderQuotaCapsuleAndPanel(false);
          }
        } catch {}
      })();
      return;
    }
    if (typeof recordTeamExhaustionInStore === 'function') {
      const res = recordTeamExhaustionInStore(apiKeyLedgerStore, {
        slotId: tp.slotId,
        model: modelName,
        observedAt: candidateObservedAt,
        ...(stepTsMs !== null ? { stepTimestampMs: stepTsMs } : {}),
        todayKey: formatLocalYmd(new Date()),
        cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs
      });
      if (res.mutated) {
        apiKeyLedgerStore = res.store;
        persistLocalFallbackLedgers();
        renderQuotaCapsuleAndPanel(false);
      }
    }
  }

  function flushPendingTeamExhaustion() {
    if (!pendingTeamExhaustion || !quotaHostState.loaded) return;
    const cand = pendingTeamExhaustion;
    pendingTeamExhaustion = null;
    if (Date.now() - cand.observedAt > 120000) return;
    if (state.route && cand.convId !== state.route) return;
    if (isManagedTeamActiveNow()) {
      maybeRecordTeamExhaustionSnapshot(cand.convId, cand.summary, cand.observedAt);
    }
  }

  function setVaultFeedback(elId, msg, tone = '') {
    const node = el(elId);
    if (!node) return;
    if (!msg) {
      node.textContent = '';
      node.hidden = true;
      node.removeAttribute('data-tone');
      return;
    }
    node.textContent = msg;
    node.hidden = false;
    if (tone) node.setAttribute('data-tone', tone);
    else node.removeAttribute('data-tone');
  }

  function resetVaultAddForm(hideForm = false) {
    const kIn = el('kv-input-key');
    const lIn = el('kv-input-label');
    const bIn = el('kv-input-balance');
    if (kIn) kIn.value = '';
    if (lIn) lIn.value = '';
    if (bIn) bIn.value = '';
    setVaultFeedback('kv-add-msg', '');
    if (hideForm) {
      const form = el('kv-add-form');
      if (form) form.hidden = true;
      const toggleBtn = el('kv-toggle-add-btn');
      if (toggleBtn) toggleBtn.textContent = '+ 添加 Key';
    }
  }

  function toggleVaultAddForm() {
    const form = el('kv-add-form');
    const toggleBtn = el('kv-toggle-add-btn');
    if (!form) return;
    const willOpen = form.hidden;
    if (willOpen) {
      form.hidden = false;
      if (toggleBtn) toggleBtn.textContent = '收起';
      setVaultFeedback('kv-add-msg', '');
      setVaultFeedback('kv-status-msg', '');
      el('kv-input-key')?.focus?.();
    } else {
      resetVaultAddForm(true);
    }
  }

  async function fillVaultKeyFromClipboard() {
    if (vaultState.busy) return;
    const kIn = el('kv-input-key');
    kIn?.focus?.();
    const readText = typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function'
      ? () => navigator.clipboard.readText()
      : null;
    if (!readText) {
      setVaultFeedback('kv-add-msg', '请按 Ctrl+V 直接粘贴 API Key 到输入框。', 'warn');
      return;
    }
    try {
      const txt = String(await readText() || '').trim();
      if (!txt || txt.length < 12 || txt.length > 256 || /[\s\x00-\x1f\x7f]/.test(txt)) {
        setVaultFeedback('kv-add-msg', '剪贴板里未检测到有效 API Key，请确认已复制或按 Ctrl+V 粘贴。', 'warn');
        return;
      }
      if (kIn) kIn.value = txt;
      setVaultFeedback('kv-add-msg', '已填入剪贴板内容，可补充备注或直接保存启用。', 'accent');
    } catch {
      setVaultFeedback('kv-add-msg', '剪贴板读取未授权，请按 Ctrl+V 直接粘贴到输入框。', 'warn');
    }
  }

  function applyVaultStateSnapshot(vObj) {
    if (!vObj || typeof vObj !== 'object') return;
    vaultState.loaded = true;
    if (typeof vObj.encryptionAvailable === 'boolean') vaultState.encryptionAvailable = vObj.encryptionAvailable;
    if (typeof vObj.selectedVaultId === 'string') vaultState.selectedVaultId = vObj.selectedVaultId;
    if (typeof vObj.readError === 'string') vaultState.readError = vObj.readError;
    else if (Array.isArray(vObj.items)) vaultState.readError = '';
    if (Array.isArray(vObj.items)) vaultState.items = vObj.items;
  }

  function applyVaultMutationResult(res) {
    if (!res || typeof res !== 'object') return;
    if (typeof res.encryptionAvailable === 'boolean' || Array.isArray(res.items) || typeof res.readError === 'string') {
      applyVaultStateSnapshot(res);
    }
    if (res.runningSlot && typeof res.runningSlot === 'object') {
      quotaHostState.runningSlot = res.runningSlot;
    }
    if (res.ledgerStore && typeof res.ledgerStore === 'object') {
      adoptAuthoritativeLedgerStore(res.ledgerStore);
    }
    if (typeof res.quotaJson === 'string' && res.quotaJson) {
      try {
        const parsed = JSON.parse(res.quotaJson);
        if (parsed) applyQuotaStatusPayload(parsed);
        return;
      } catch {}
    }
    renderQuotaCapsuleAndPanel(true);
  }

  async function submitVaultAddForm(activateNow) {
    if (vaultState.busy) return;
    if (typeof window === 'undefined' || typeof window.contextMeterAPI?.addApiKeyToVault !== 'function') return;
    const rawKey = String(el('kv-input-key')?.value || '').trim();
    const label = String(el('kv-input-label')?.value || '').trim();
    const balEl = el('kv-input-balance');
    const rawBal = String(balEl?.value || '').trim();
    if (!rawKey) {
      setVaultFeedback('kv-add-msg', '请先粘贴 API Key 或点击「剪贴板」填入。', 'warn');
      return;
    }
    if (balEl?.validity?.badInput || (rawBal && !Number.isFinite(Number(rawBal)))) {
      setVaultFeedback('kv-add-msg', '初始余额请输入有效数字，或留空。', 'warn');
      return;
    }
    vaultState.busy = true;
    renderChannelSwitcher();
    setVaultFeedback('kv-add-msg', activateNow ? '正在加密保存并写入宿主配置…' : '正在加密保存…');
    try {
      const res = await window.contextMeterAPI.addApiKeyToVault({
        apiKey: rawKey,
        label,
        initialBalanceUSD: rawBal ? Number(rawBal) : undefined,
        activate: Boolean(activateNow)
      });
      if (!res?.ok) {
        setVaultFeedback('kv-add-msg', res?.error || '保存失败', 'danger');
        return;
      }
      resetVaultAddForm(true);
      setVaultFeedback('kv-status-msg', activateNow ? '已加密保存并写入宿主，点击上方「立即重启」生效。' : '已加密存入本地 Key 库。', 'accent');
      applyVaultMutationResult(res);
    } catch (e) {
      setVaultFeedback('kv-add-msg', e?.message || '保存失败', 'danger');
    } finally {
      vaultState.busy = false;
      renderChannelSwitcher();
    }
  }

  async function activateVaultKeyById(id) {
    if (vaultState.busy || !id) return;
    if (typeof window === 'undefined' || typeof window.contextMeterAPI?.activateVaultApiKey !== 'function') return;
    vaultState.busy = true;
    setVaultFeedback('kv-status-msg', '正在切换至选定 API Key…');
    renderChannelSwitcher();
    try {
      const res = await window.contextMeterAPI.activateVaultApiKey(id);
      if (!res?.ok) {
        setVaultFeedback('kv-status-msg', res?.error || '切换失败', 'danger');
        return;
      }
      setVaultFeedback('kv-status-msg', '');
      applyVaultMutationResult(res);
    } catch (e) {
      setVaultFeedback('kv-status-msg', e?.message || '切换失败', 'danger');
    } finally {
      vaultState.busy = false;
      renderChannelSwitcher();
    }
  }

  async function switchChannelToSubscription() {
    if (vaultState.busy) return;
    if (typeof window === 'undefined' || typeof window.contextMeterAPI?.switchToSubscription !== 'function') return;
    vaultState.busy = true;
    setVaultFeedback('kv-status-msg', '正在切回账号订阅（本地加密 Key 保留不删）…');
    renderChannelSwitcher();
    try {
      const res = await window.contextMeterAPI.switchToSubscription();
      if (!res?.ok) {
        setVaultFeedback('kv-status-msg', res?.error || '切回订阅失败', 'danger');
        return;
      }
      setVaultFeedback('kv-status-msg', '');
      applyVaultMutationResult(res);
    } catch (e) {
      setVaultFeedback('kv-status-msg', e?.message || '切回订阅失败', 'danger');
    } finally {
      vaultState.busy = false;
      renderChannelSwitcher();
    }
  }

  async function removeVaultKeyById(id) {
    if (vaultState.busy || !id) return;
    if (vaultState.pendingDeleteId !== id) {
      vaultState.pendingDeleteId = id;
      if (vaultState.pendingDeleteTimer) clearTimeout(vaultState.pendingDeleteTimer);
      vaultState.pendingDeleteTimer = setTimeout(() => {
        vaultState.pendingDeleteId = '';
        renderChannelSwitcher();
      }, 3000);
      renderChannelSwitcher();
      return;
    }
    vaultState.pendingDeleteId = '';
    if (vaultState.pendingDeleteTimer) {
      clearTimeout(vaultState.pendingDeleteTimer);
      vaultState.pendingDeleteTimer = null;
    }
    if (typeof window === 'undefined' || typeof window.contextMeterAPI?.removeApiKeyFromVault !== 'function') return;
    vaultState.busy = true;
    renderChannelSwitcher();
    try {
      const res = await window.contextMeterAPI.removeApiKeyFromVault(id);
      if (!res?.ok) {
        setVaultFeedback('kv-status-msg', res?.error || '移除失败', 'danger');
        return;
      }
      setVaultFeedback('kv-status-msg', '已从本地加密库移除（不影响宿主当前运行状态）。');
      applyVaultMutationResult(res);
    } catch (e) {
      setVaultFeedback('kv-status-msg', e?.message || '移除失败', 'danger');
    } finally {
      vaultState.busy = false;
      renderChannelSwitcher();
    }
  }

  async function triggerHostRelaunch() {
    if (vaultState.relaunching) return;
    if (typeof window === 'undefined' || typeof window.contextMeterAPI?.relaunchApp !== 'function') return;
    vaultState.relaunching = true;
    const btn = el('ak-relaunch-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '重启中…';
    }
    try {
      await window.contextMeterAPI.relaunchApp();
    } catch (e) {
      vaultState.relaunching = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = '立即重启';
      }
      setVaultFeedback('kv-status-msg', e?.message || '触发重启失败，请手动重启 Antigravity。', 'danger');
    }
  }

  function matchVaultItemWithStatus(item, akStatus) {
    if (!item || !akStatus || !akStatus.hasSavedKey) return false;
    const hostLen = Math.max(0, Number(akStatus.savedKeyLength) || 0);
    const hostSuffix = typeof akStatus.savedKeySuffix === 'string' ? akStatus.savedKeySuffix.trim() : '';
    if (hostLen > 0 && item.keyLength > 0 && item.keyLength !== hostLen) return false;
    if (hostSuffix && item.tail4) {
      return item.tail4.endsWith(hostSuffix) || hostSuffix.endsWith(item.tail4);
    }
    return false;
  }

  function resolveUniqueVaultMatchId(items, akStatus, selectedId = '') {
    if (!Array.isArray(items) || items.length === 0 || !akStatus || !akStatus.hasSavedKey) {
      return { id: '', ambiguous: false };
    }
    const matches = items.filter(it => matchVaultItemWithStatus(it, akStatus));
    if (matches.length === 0) return { id: '', ambiguous: false };
    if (selectedId) {
      const exact = matches.find(it => it.id === selectedId);
      if (exact) return { id: exact.id, ambiguous: false };
    }
    if (matches.length === 1) return { id: matches[0].id, ambiguous: false };
    return { id: '', ambiguous: true };
  }

  function findLedgerEntryForVaultItem(item) {
    if (!item || !apiKeyLedgerStore?.slots) return null;
    if (apiKeyLedgerStore.slots[item.id]) {
      return apiKeyLedgerStore.slots[item.id];
    }
    if (item.hostSlotId && apiKeyLedgerStore.slots[item.hostSlotId]) {
      const dupHostSlot = (vaultState.items || []).filter(other => other && other.hostSlotId === item.hostSlotId).length > 1;
      if (!dupHostSlot) return apiKeyLedgerStore.slots[item.hostSlotId];
    }
    if (item.keyLength > 0 && item.tail4) {
      for (const [slotKey, val] of Object.entries(apiKeyLedgerStore.slots)) {
        const m = slotKey.match(/^(\d+):([a-zA-Z0-9_-]+)$/);
        if (m && Number(m[1]) === item.keyLength && item.tail4.endsWith(m[2])) {
          const dupSuffix = (vaultState.items || []).filter(other =>
            other && other.keyLength === Number(m[1]) && other.tail4 && other.tail4.endsWith(m[2])
          ).length > 1;
          if (!dupSuffix) return val;
        }
      }
    }
    return null;
  }

  function canUseChannelSwitcher() {
    const hasVaultApi = typeof window !== 'undefined' && typeof window.contextMeterAPI?.addApiKeyToVault === 'function';
    const hostSupported = quotaHostState.apiKeyStatus?.supported === true;
    return Boolean(hostSupported && (hasVaultApi || vaultState.loaded));
  }

  function renderPendingRestartBanner() {
    const ak = quotaHostState.apiKeyStatus;
    const pendingDot = el('quota-pending-dot');
    const banner = el('ak-restart-banner');
    const msgEl = el('ak-restart-msg');
    const btn = el('ak-relaunch-btn');
    const hasRestart = Boolean(ak && ak.restartMessage);
    if (pendingDot) pendingDot.hidden = !hasRestart;
    if (!banner) return;
    banner.hidden = !hasRestart;
    if (!hasRestart) return;
    if (msgEl) {
      if (ak.hasSavedKey && !ak.active) {
        const mask = ak.savedKeySuffix ? `•••${ak.savedKeySuffix}` : 'API Key';
        msgEl.textContent = `已切至 ${mask}，重启后生效`;
      } else if (!ak.hasSavedKey && ak.active) {
        msgEl.textContent = '已切回账号订阅，重启后生效';
      } else if (ak.hasSavedKey && ak.active) {
        const mask = ak.savedKeySuffix ? `•••${ak.savedKeySuffix}` : '新 Key';
        msgEl.textContent = `已更新为 ${mask}，重启后生效`;
      } else {
        msgEl.textContent = ak.restartMessage || '通道已变更，重启后生效';
      }
    }
    if (btn) {
      const canRelaunch = typeof window !== 'undefined' && typeof window.contextMeterAPI?.relaunchApp === 'function';
      btn.hidden = !canRelaunch;
      btn.disabled = vaultState.relaunching;
      btn.textContent = vaultState.relaunching ? '重启中…' : '立即重启';
    }
  }

  function shortenTierBadge(tierName) {
    const raw = String(tierName || '').trim();
    if (!raw) return '';
    if (/^google\s+ai\s+/i.test(raw)) return raw.replace(/^google\s+ai\s+/i, '').trim();
    if (/^gemini\s+teams?\s+standard$/i.test(raw)) return 'Team';
    if (/^gemini\s+teams?\s+premium$/i.test(raw)) return 'Team Premium';
    if (/^gemini\s+teams?$/i.test(raw)) return 'Team';
    return raw;
  }

  function formatShortSyncTime(tsMs) {
    const n = Number(tsMs);
    if (!Number.isFinite(n) || n <= 0) return '';
    const d = new Date(n);
    if (Number.isNaN(d.getTime())) return '';
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const da = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${mo}/${da} ${hh}:${mm}`;
  }

  function formatLivePersonalRowSummary(normQuota) {
    const ag = normQuota?.activeGroup;
    if (!ag || !Array.isArray(ag.buckets) || ag.buckets.length === 0) {
      return { kind: 'personal', hasQuota: false, tone: 'normal', summaryText: '暂无配额数据', detailText: '' };
    }
    const fmtBucket = (b, lbl) => {
      const tag = lbl || b.shortLabel || b.windowCode || b.fullLabel || '';
      const pct = b.remainingPct;
      if ((pct < 100 || pct <= 20) && b.countdownCompact) {
        return `${tag ? tag + ' ' : ''}${pct}% (${b.countdownCompact})`;
      }
      return `${tag ? tag + ' ' : ''}${pct}%`;
    };
    const b5h = ag.buckets.find(b => b.windowCode === '5h');
    const b7d = ag.buckets.find(b => b.windowCode === '7d');
    let summaryText = '';
    if (b5h || b7d) {
      summaryText = [b5h ? fmtBucket(b5h, '5h') : '', b7d ? fmtBucket(b7d, '7d') : ''].filter(Boolean).join(' · ');
    } else if (ag.bottleneck) {
      summaryText = fmtBucket(ag.bottleneck, ag.bottleneck.shortLabel || ag.bottleneck.windowCode);
    }
    const detailText = ag.buckets.map(b => {
      const name = b.fullLabel || b.shortLabel || '配额';
      return b.resetTimeZh ? `${name} ${b.remainingPct}% · ${b.resetTimeZh} 重置` : `${name} ${b.remainingPct}%`;
    }).join(' / ');
    return {
      kind: 'personal',
      hasQuota: true,
      tone: ag.bottleneck?.tone || normQuota.tone || 'normal',
      summaryText: summaryText || '暂无配额数据',
      detailText
    };
  }

  async function removeStoredAccountByKey(row) {
    if (!row || vaultState.busy) return;
    const delKey = row.email || row.teamSlotId || row.rowKey;
    if (!delKey) return;
    if (vaultState.pendingAccountDeleteKey !== delKey) {
      vaultState.pendingAccountDeleteKey = delKey;
      if (vaultState.pendingAccountDeleteTimer) clearTimeout(vaultState.pendingAccountDeleteTimer);
      vaultState.pendingAccountDeleteTimer = setTimeout(() => {
        vaultState.pendingAccountDeleteKey = '';
        vaultState.pendingAccountDeleteTimer = null;
        renderChannelSwitcher();
      }, 3000);
      renderChannelSwitcher();
      return;
    }
    vaultState.pendingAccountDeleteKey = '';
    if (vaultState.pendingAccountDeleteTimer) {
      clearTimeout(vaultState.pendingAccountDeleteTimer);
      vaultState.pendingAccountDeleteTimer = null;
    }
    const payload = {
      email: row.email || '',
      teamSlotId: row.teamSlotId || ''
    };
    if (typeof window !== 'undefined' && typeof window.contextMeterAPI?.removeAccountQuota === 'function') {
      vaultState.busy = true;
      renderChannelSwitcher();
      try {
        const res = await window.contextMeterAPI.removeAccountQuota(payload);
        if (!res?.ok) {
          setVaultFeedback('kv-status-msg', res?.error || '移除失败', 'danger');
          return;
        }
        if (res.accountQuotas && typeof res.accountQuotas === 'object') {
          adoptAuthoritativeAccountQuotas(res.accountQuotas);
        } else if (row.email && typeof removeAccountQuotaEntry === 'function') {
          const rm = removeAccountQuotaEntry(accountQuotaStore, row.email);
          if (rm?.mutated) {
            accountQuotaStore = rm.store;
            persistLocalFallbackAccountQuotas();
          }
        }
        if (res.ledgerStore && typeof res.ledgerStore === 'object') {
          adoptAuthoritativeLedgerStore(res.ledgerStore);
        }
        setVaultFeedback('kv-status-msg', '已移除该历史账号记录。');
        renderQuotaCapsuleAndPanel(false);
      } catch (e) {
        setVaultFeedback('kv-status-msg', e?.message || '移除失败', 'danger');
      } finally {
        vaultState.busy = false;
        renderChannelSwitcher();
      }
      return;
    }

    let removedRecord = null;
    if (row.email) {
      if (typeof removeAccountQuotaEntry === 'function') {
        const rm = removeAccountQuotaEntry(accountQuotaStore, row.email);
        if (rm?.mutated) {
          removedRecord = rm.removedRecord || null;
          accountQuotaStore = rm.store;
          persistLocalFallbackAccountQuotas();
        }
      } else if (accountQuotaStore?.accounts && Object.prototype.hasOwnProperty.call(accountQuotaStore.accounts, row.email)) {
        removedRecord = accountQuotaStore.accounts[row.email];
        delete accountQuotaStore.accounts[row.email];
        persistLocalFallbackAccountQuotas();
      }
    }
    const activeTeam = getActiveTeamProfile();
    const isSubActive = !quotaHostState.apiKeyStatus?.active;
    const isTeamKey = s => typeof isTeamSlotId === 'function' ? isTeamSlotId(s) : String(s || '').startsWith('team:');
    const candidateSlots = new Set([
      row.teamSlotId,
      removedRecord?.teamSlotId,
      (row.email && typeof buildTeamSlotId === 'function') ? buildTeamSlotId(row.email) : ''
    ].filter(s => s && isTeamKey(s)));
    let ledgerMutated = false;
    for (const tsId of candidateSlots) {
      if (apiKeyLedgerStore?.slots?.[tsId] && !(isSubActive && activeTeam?.active && activeTeam.slotId === tsId)) {
        delete apiKeyLedgerStore.slots[tsId];
        ledgerMutated = true;
      }
    }
    if (ledgerMutated) persistLocalFallbackLedgers();
    setVaultFeedback('kv-status-msg', '已移除该历史账号记录。');
    renderQuotaCapsuleAndPanel(false);
  }

  function buildAccountOverviewRows(nowMs = Date.now(), normQuotaArg = null, teamProfileArg = null) {
    const ak = quotaHostState.apiKeyStatus || {};
    const isApiKeyActive = Boolean(ak.active);
    const hasSavedKey = Boolean(ak.hasSavedKey);
    const currentModel = state.latest?.rawModel || state.latest?.model || '';
    const normQuota = normQuotaArg || (!isApiKeyActive && typeof normalizeQuotaSummary === 'function'
      ? normalizeQuotaSummary(quotaHostState.quotaSummary, {
          currentModel,
          cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs,
          nowMs
        })
      : { hasQuota: false, groups: [] });
    const activeTeam = teamProfileArg || (!isApiKeyActive ? getActiveTeamProfile() : { active: false });
    const currentEmail = normalizeEmailSafe(quotaHostState.accountEmail);
    const hasActivePersonal = Boolean(!isApiKeyActive && normQuota?.hasQuota);
    const hasActiveTeam = Boolean(!isApiKeyActive && activeTeam?.active);
    const rows = [];

    // 1. Collect remembered accounts from accountQuotaStore
    const storedList = Object.values(accountQuotaStore?.accounts || {});
    for (const rec of storedList) {
      if (!rec || typeof rec !== 'object') continue;
      const email = normalizeEmailSafe(rec.email);
      if (!email) continue;
      rows.push({
        rowKey: `acct:${email}`,
        email,
        domain: rec.domain || email.slice(email.lastIndexOf('@') + 1),
        displayName: email,
        kind: rec.kind === 'team' ? 'team' : 'personal',
        tierId: rec.tierId || '',
        tierName: rec.tierName || (rec.kind === 'team' ? 'Gemini Team' : ''),
        teamSlotId: rec.teamSlotId || '',
        observedAt: Number(rec.observedAt) || 0,
        groups: Array.isArray(rec.groups) ? rec.groups : [],
        isFallbackCurrent: false
      });
    }

    // 2. Synthesize rows for any team:* slot in apiKeyLedgerStore not already represented
    const slots = apiKeyLedgerStore?.slots || {};
    const isTeamKey = k => typeof isTeamSlotId === 'function' ? isTeamSlotId(k) : String(k || '').startsWith('team:');
    for (const [slotKey, slotVal] of Object.entries(slots)) {
      if (!isTeamKey(slotKey) || !slotVal || typeof slotVal !== 'object') continue;
      const alreadyMatched = rows.some(r => {
        if (r.teamSlotId && r.teamSlotId === slotKey) return true;
        if (slotVal.accountEmail && r.email && r.email === normalizeEmailSafe(slotVal.accountEmail)) return true;
        if (r.kind === 'team' && r.domain) {
          const domSlot = typeof buildTeamSlotId === 'function' ? buildTeamSlotId(r.domain) : `team:${r.domain}`;
          if (domSlot === slotKey) return true;
        }
        return false;
      });
      if (alreadyMatched) continue;
      const suffix = slotKey.replace(/^team:/, '');
      const synEmail = normalizeEmailSafe(slotVal.accountEmail || suffix);
      const synDomain = slotVal.accountDomain || (synEmail ? synEmail.slice(synEmail.lastIndexOf('@') + 1) : suffix);
      rows.push({
        rowKey: synEmail ? `acct:${synEmail}` : `slot:${slotKey}`,
        email: synEmail,
        domain: synDomain,
        displayName: synEmail || slotVal.accountDomain || suffix,
        kind: 'team',
        tierId: '',
        tierName: slotVal.tierName || 'Gemini Team',
        teamSlotId: slotKey,
        observedAt: Number(slotVal.updatedAt || slotVal.cycleResetAt || slotVal.slotCreatedAt) || 0,
        groups: [],
        isFallbackCurrent: false
      });
    }

    // 3. Ensure currently signed-in host account is represented
    if (currentEmail) {
      if (!rows.some(r => r.email === currentEmail)) {
        if (hasActiveTeam) {
          rows.push({
            rowKey: `acct:${currentEmail}`,
            email: currentEmail,
            domain: activeTeam.domain || quotaHostState.accountDomain || currentEmail.slice(currentEmail.lastIndexOf('@') + 1),
            displayName: currentEmail,
            kind: 'team',
            tierId: activeTeam.tierId || '',
            tierName: activeTeam.tierName || 'Gemini Team',
            teamSlotId: activeTeam.slotId || '',
            observedAt: nowMs,
            groups: [],
            isFallbackCurrent: false
          });
        } else {
          rows.push({
            rowKey: `acct:${currentEmail}`,
            email: currentEmail,
            domain: quotaHostState.accountDomain || currentEmail.slice(currentEmail.lastIndexOf('@') + 1),
            displayName: currentEmail,
            kind: 'personal',
            tierId: quotaHostState.userTier?.id || '',
            tierName: quotaHostState.userTier?.name || ANTIGRAVITY_TOKEN_DATA.userTier?.name || '',
            teamSlotId: '',
            observedAt: nowMs,
            groups: [],
            isFallbackCurrent: false
          });
        }
      }
    } else if (hasActiveTeam) {
      const matchedTeam = rows.some(r =>
        r.kind === 'team' && r.teamSlotId && (
          r.teamSlotId === activeTeam.slotId ||
          (activeTeam.legacyDomainSlotId && r.teamSlotId === activeTeam.legacyDomainSlotId)
        )
      );
      if (!matchedTeam) {
        rows.push({
          rowKey: activeTeam.slotId ? `slot:${activeTeam.slotId}` : 'current:team',
          email: '',
          domain: activeTeam.domain || '',
          displayName: activeTeam.displayDomain || '当前订阅账号',
          kind: 'team',
          tierId: activeTeam.tierId || '',
          tierName: activeTeam.tierName || 'Gemini Team',
          teamSlotId: activeTeam.slotId || '',
          observedAt: nowMs,
          groups: [],
          isFallbackCurrent: true
        });
      }
    } else if (hasActivePersonal) {
      rows.push({
        rowKey: 'current:personal',
        email: '',
        domain: quotaHostState.accountDomain || '',
        displayName: '当前订阅账号',
        kind: 'personal',
        tierId: quotaHostState.userTier?.id || '',
        tierName: quotaHostState.userTier?.name || ANTIGRAVITY_TOKEN_DATA.userTier?.name || '',
        teamSlotId: '',
        observedAt: nowMs,
        groups: [],
        isFallbackCurrent: true
      });
    }

    // 4. Tag host-signed-in & active-channel flags
    for (const row of rows) {
      const isHostSignedInAccount = Boolean(
        (row.email && currentEmail && row.email === currentEmail) ||
        (!row.email && row.isFallbackCurrent) ||
        (!currentEmail && !isApiKeyActive && row.kind === 'team' && activeTeam?.active && row.teamSlotId && (
          row.teamSlotId === activeTeam.slotId ||
          (activeTeam.legacyDomainSlotId && row.teamSlotId === activeTeam.legacyDomainSlotId)
        ))
      );
      row.isHostSignedInAccount = isHostSignedInAccount;
      row.isCurrentActiveChannel = Boolean(!isApiKeyActive && isHostSignedInAccount);
    }

    // Ensure API Key / pending-switch modes always expose a subscription row for switching back
    if ((isApiKeyActive || hasSavedKey) && !rows.some(r => r.isHostSignedInAccount)) {
      rows.unshift({
        rowKey: 'current:sub-fallback',
        email: '',
        domain: quotaHostState.accountDomain || '',
        displayName: '当前订阅账号',
        kind: 'personal',
        tierId: quotaHostState.userTier?.id || '',
        tierName: quotaHostState.userTier?.name || ANTIGRAVITY_TOKEN_DATA.userTier?.name || '',
        teamSlotId: '',
        observedAt: nowMs,
        groups: [],
        isFallbackCurrent: true,
        isHostSignedInAccount: true,
        isCurrentActiveChannel: false
      });
    }

    // 5. Sort: active channel / signed-in host account first, then newest observedAt
    rows.sort((a, b) => {
      if (a.isCurrentActiveChannel !== b.isCurrentActiveChannel) return a.isCurrentActiveChannel ? -1 : 1;
      if (a.isHostSignedInAccount !== b.isHostSignedInAccount) return a.isHostSignedInAccount ? -1 : 1;
      return (Number(b.observedAt) || 0) - (Number(a.observedAt) || 0) || String(a.displayName || '').localeCompare(String(b.displayName || ''));
    });

    // 6. Evaluate quota summary for each row
    for (const row of rows) {
      if (row.isCurrentActiveChannel && row.kind === 'personal' && normQuota?.hasQuota) {
        row.evalRes = formatLivePersonalRowSummary(normQuota);
      } else if (typeof evaluateStoredAccountQuota === 'function') {
        const evalRes = evaluateStoredAccountQuota(row, {
          nowMs,
          ledgerStore: apiKeyLedgerStore,
          currentModel
        });
        if (!evalRes.summaryText && row.isFallbackCurrent && isApiKeyActive) {
          evalRes.summaryText = '切回后恢复账号订阅配额';
        }
        row.evalRes = evalRes;
      } else {
        row.evalRes = {
          kind: row.kind,
          hasQuota: false,
          tone: 'normal',
          summaryText: row.isFallbackCurrent && isApiKeyActive ? '切回后恢复账号订阅配额' : '暂无配额数据',
          detailText: ''
        };
      }
    }

    return rows;
  }

  function renderChannelSwitcher(normQuotaArg = null, teamProfileArg = null) {
    const sec = el('quota-channel-sec');
    if (!sec) return;

    const nowMs = Date.now();
    const ak = quotaHostState.apiKeyStatus || {};
    const isApiKeyActive = Boolean(ak.active);
    const hasSavedKey = Boolean(ak.hasSavedKey);
    const hasRestart = Boolean(ak.restartMessage);
    const items = Array.isArray(vaultState.items) ? vaultState.items : [];
    const canAddApiKey = canUseChannelSwitcher();
    const accountRows = buildAccountOverviewRows(nowMs, normQuotaArg, teamProfileArg);

    const show = accountRows.length > 0 || items.length > 0 || isApiKeyActive || hasSavedKey || canAddApiKey;
    sec.hidden = !show;
    if (!show) return;

    const toggleAddBtn = el('kv-toggle-add-btn');
    if (toggleAddBtn) {
      toggleAddBtn.hidden = !(canAddApiKey && vaultState.encryptionAvailable && !vaultState.readError);
    }

    const listEl = el('kv-list');
    if (!listEl) return;
    listEl.replaceChildren();

    const savedMatch = resolveUniqueVaultMatchId(items, ak, vaultState.selectedVaultId);
    const runningAkForMatch = quotaHostState.runningSlot?.active
      ? { hasSavedKey: true, savedKeyLength: quotaHostState.runningSlot.savedKeyLength || 0, savedKeySuffix: quotaHostState.runningSlot.savedKeySuffix || '' }
      : (isApiKeyActive && !hasRestart ? ak : null);
    const runningMatch = runningAkForMatch
      ? resolveUniqueVaultMatchId(items, runningAkForMatch, !hasRestart ? vaultState.selectedVaultId : '')
      : { id: '', ambiguous: false };

    const canSwitchSub = canAddApiKey && typeof window !== 'undefined' && typeof window.contextMeterAPI?.switchToSubscription === 'function';

    for (const row of accountRows) {
      const acctRow = document.createElement('div');
      acctRow.className = 'kv-row kv-row-acct';
      acctRow.setAttribute('data-active', String(Boolean(row.isCurrentActiveChannel)));
      if (row.email) acctRow.setAttribute('data-acct-email', row.email);
      if (row.teamSlotId) acctRow.setAttribute('data-team-slot', row.teamSlotId);

      const topLine = document.createElement('div');
      topLine.className = 'kv-acct-top';

      const idWrap = document.createElement('div');
      idWrap.className = 'kv-acct-id';

      const emailEl = document.createElement('span');
      emailEl.className = 'kv-acct-email';
      emailEl.textContent = row.email || row.displayName || '当前订阅账号';
      idWrap.appendChild(emailEl);

      if (row.tierName) {
        const tierEl = document.createElement('span');
        tierEl.className = 'kv-row-mask';
        tierEl.textContent = shortenTierBadge(row.tierName);
        idWrap.appendChild(tierEl);
      }

      const ops = document.createElement('div');
      ops.className = 'kv-row-ops';
      if (!isApiKeyActive && row.isHostSignedInAccount) {
        if (hasSavedKey && canSwitchSub) {
          const btn = document.createElement('button');
          btn.className = 'kv-mini-btn';
          btn.type = 'button';
          btn.disabled = vaultState.busy;
          btn.textContent = '切回订阅';
          btn.addEventListener('click', () => { void switchChannelToSubscription(); });
          ops.appendChild(btn);
        } else {
          const tag = document.createElement('span');
          tag.className = 'kv-tag';
          tag.setAttribute('data-tone', 'accent');
          tag.textContent = '当前使用';
          ops.appendChild(tag);
        }
      } else if (isApiKeyActive && row.isHostSignedInAccount) {
        if (!hasSavedKey) {
          const tag = document.createElement('span');
          tag.className = 'kv-tag';
          tag.setAttribute('data-tone', 'warn');
          tag.textContent = '待重启';
          ops.appendChild(tag);
        } else if (canSwitchSub) {
          const btn = document.createElement('button');
          btn.className = 'kv-mini-btn';
          btn.type = 'button';
          btn.disabled = vaultState.busy;
          btn.textContent = '切回订阅';
          btn.addEventListener('click', () => { void switchChannelToSubscription(); });
          ops.appendChild(btn);
        }
      } else {
        const delKey = row.email || row.teamSlotId || row.rowKey;
        const delBtn = document.createElement('button');
        delBtn.className = 'kv-del-btn';
        delBtn.type = 'button';
        delBtn.disabled = vaultState.busy;
        delBtn.setAttribute('data-acct-del', delKey);
        const isConfirm = vaultState.pendingAccountDeleteKey === delKey;
        if (isConfirm) delBtn.setAttribute('data-confirm', 'true');
        delBtn.title = isConfirm ? '再次点击确认移除此历史账号记录' : '移除此历史账号记录';
        delBtn.textContent = isConfirm ? '删?' : '×';
        delBtn.addEventListener('click', () => { void removeStoredAccountByKey(row); });
        ops.appendChild(delBtn);
      }

      topLine.appendChild(idWrap);
      topLine.appendChild(ops);
      acctRow.appendChild(topLine);

      const subLine = document.createElement('div');
      subLine.className = 'kv-acct-sub';
      const quotaEl = document.createElement('span');
      quotaEl.className = 'kv-acct-quota';
      quotaEl.setAttribute('data-tone', row.evalRes?.tone || 'normal');
      quotaEl.textContent = row.evalRes?.summaryText || '暂无配额数据';
      subLine.appendChild(quotaEl);
      acctRow.appendChild(subLine);

      const tipParts = [];
      if (row.evalRes?.detailText) tipParts.push(row.evalRes.detailText);
      if (!row.isCurrentActiveChannel && row.kind === 'personal' && row.observedAt) {
        const syncStr = formatShortSyncTime(row.observedAt);
        if (syncStr) tipParts.push(`上次同步 ${syncStr}`);
      }
      if (tipParts.length > 0) acctRow.title = tipParts.join(' · ');

      listEl.appendChild(acctRow);
    }

    const hasApiKeyRows = items.length > 0 || (hasSavedKey && !savedMatch.id);
    if (hasApiKeyRows && accountRows.length > 0) {
      const divEl = document.createElement('div');
      divEl.className = 'kv-divider';
      listEl.appendChild(divEl);
    }

    if (hasApiKeyRows) {
      for (const item of items) {
        const isMatchedRunning = Boolean(isApiKeyActive && runningMatch.id && runningMatch.id === item.id);
        const isMatchedSaved = Boolean(hasSavedKey && savedMatch.id && savedMatch.id === item.id);
        const isCurrentRunning = isMatchedRunning && !hasRestart;
        const isQueuedTarget = isMatchedSaved && (!isApiKeyActive || hasRestart);

        const row = document.createElement('div');
        row.className = 'kv-row';
        row.setAttribute('data-active', String(isCurrentRunning || isMatchedRunning));

        const main = document.createElement('div');
        main.className = 'kv-row-main';
        const nameEl = document.createElement('span');
        nameEl.className = 'kv-row-name';
        nameEl.textContent = item.label || 'API Key';
        const maskEl = document.createElement('span');
        maskEl.className = 'kv-row-mask';
        maskEl.textContent = item.displayMask || (item.tail4 ? `•••${item.tail4}` : 'Key');
        main.appendChild(nameEl);
        main.appendChild(maskEl);

        const ledgerEntry = findLedgerEntryForVaultItem(item);
        if (ledgerEntry && typeof evaluateApiKeyBalance === 'function') {
          const ev = evaluateApiKeyBalance(ledgerEntry);
          if (ev.configured) {
            const balEl = document.createElement('span');
            balEl.className = 'kv-row-bal';
            balEl.setAttribute('data-tone', ev.tone || 'normal');
            balEl.textContent = ev.pillText;
            main.appendChild(balEl);
          }
        }

        const ops = document.createElement('div');
        ops.className = 'kv-row-ops';
        if (isCurrentRunning) {
          const tag = document.createElement('span');
          tag.className = 'kv-tag';
          tag.setAttribute('data-tone', 'accent');
          tag.textContent = '当前使用';
          ops.appendChild(tag);
        } else if (isQueuedTarget) {
          const tag = document.createElement('span');
          tag.className = 'kv-tag';
          tag.setAttribute('data-tone', 'warn');
          tag.textContent = '待重启';
          ops.appendChild(tag);
        } else {
          const useBtn = document.createElement('button');
          useBtn.className = 'kv-mini-btn';
          useBtn.type = 'button';
          useBtn.disabled = vaultState.busy;
          useBtn.textContent = isMatchedRunning ? '保留当前' : '启用';
          useBtn.addEventListener('click', () => { void activateVaultKeyById(item.id); });
          ops.appendChild(useBtn);
        }

        const delBtn = document.createElement('button');
        delBtn.className = 'kv-del-btn';
        delBtn.type = 'button';
        delBtn.disabled = vaultState.busy;
        const isConfirm = vaultState.pendingDeleteId === item.id;
        if (isConfirm) delBtn.setAttribute('data-confirm', 'true');
        delBtn.title = isConfirm ? '再次点击确认从本地加密库移除' : '从本地加密库移除此 Key';
        delBtn.textContent = isConfirm ? '删?' : '×';
        delBtn.addEventListener('click', () => { void removeVaultKeyById(item.id); });
        ops.appendChild(delBtn);

        row.appendChild(main);
        row.appendChild(ops);
        listEl.appendChild(row);
      }

      if (hasSavedKey && !savedMatch.id) {
        const uRow = document.createElement('div');
        uRow.className = 'kv-row';
        uRow.setAttribute('data-active', String(isApiKeyActive));
        const uMain = document.createElement('div');
        uMain.className = 'kv-row-main';
        const uName = document.createElement('span');
        uName.className = 'kv-row-name';
        uName.textContent = savedMatch.ambiguous ? '宿主当前配置（同尾号待确认）' : '宿主已存 Key';
        const uMask = document.createElement('span');
        uMask.className = 'kv-row-mask';
        uMask.textContent = ak.savedKeySuffix ? `•••${ak.savedKeySuffix}` : '未托管';
        uMain.appendChild(uName);
        uMain.appendChild(uMask);
        const uOps = document.createElement('div');
        uOps.className = 'kv-row-ops';
        const uTag = document.createElement('span');
        uTag.className = 'kv-tag';
        if (isApiKeyActive && !hasRestart) uTag.setAttribute('data-tone', 'accent');
        else if (hasRestart) uTag.setAttribute('data-tone', 'warn');
        uTag.textContent = savedMatch.ambiguous
          ? (hasRestart ? '待重启' : '当前使用')
          : (isApiKeyActive ? (hasRestart ? '待重启' : '当前 · 未托管') : '待重启 · 未托管');
        uOps.appendChild(uTag);
        uRow.appendChild(uMain);
        uRow.appendChild(uOps);
        listEl.appendChild(uRow);
      }
    }

    if (vaultState.readError) {
      setVaultFeedback('kv-status-msg', vaultState.readError, 'danger');
    } else if (canAddApiKey && !vaultState.encryptionAvailable && vaultState.loaded) {
      setVaultFeedback('kv-status-msg', '当前环境不支持受保护的系统级加密存储，已禁用本地 Key 托管。');
    }
  }

  function syncQuotaBadgeText() {
    const amtEl = el('quota-amount');
    if (!amtEl) return;
    const nextText = state.layoutMode === 'compact'
      ? (lastQuotaPillCompactText || lastQuotaPillWideText)
      : lastQuotaPillWideText;
    if (nextText && amtEl.textContent !== nextText) {
      amtEl.textContent = nextText;
    }
  }

  function renderQuotaCapsuleAndPanel(rebuildList = false) {
    const badgeQuota = el('badge-quota');
    const ringWrap = el('quota-ring-wrap');
    const ringFill = el('quota-ring-fill');
    const keyIcon = el('quota-key-icon');
    const overQuotaBtn = el('overflow-quota-btn');
    const overQuotaLbl = el('overflow-quota-lbl');
    const overQuotaVal = el('overflow-quota-val');
    const reopenBtn = el('apikey-ledger-reopen');
    const panelOpenQuotaBtn = el('panel-open-quota-btn');
    const tipEl = el('context-tooltip');
    if (!badgeQuota) return;

    reconcileActiveApiKeySpend();

    const isApiKeyActive = Boolean(quotaHostState.apiKeyStatus?.active);
    const pTitle = el('panel-quota-title');
    const pPill = el('panel-quota-pill');
    const pRefresh = el('quota-refresh-btn');
    const viewSub = el('quota-view-sub');
    const viewTeam = el('quota-view-team');
    const viewAk = el('quota-view-apikey');

    if (isApiKeyActive) {
      const slot = getActiveApiKeySlot();
      if (formBoundSlotId !== slot.slotId) {
        populateApiKeyInputsFromActiveSlot();
      }
      const entry = apiKeyLedgerStore.slots[slot.slotId] || null;
      const evalRes = typeof evaluateApiKeyBalance === 'function'
        ? evaluateApiKeyBalance(entry)
        : { configured: false, hidden: false, warnUSD: 15, spentUSD: 0, remainingUSD: null, tone: 'muted', pillText: 'KEY', compactPillText: 'KEY' };

      if (reopenBtn) {
        reopenBtn.hidden = !evalRes.hidden;
        if (evalRes.hidden) reopenBtn.textContent = 'KEY 余额';
      }
      if (panelOpenQuotaBtn) {
        panelOpenQuotaBtn.hidden = false;
        panelOpenQuotaBtn.textContent = 'KEY 余额';
      }
      const hasApiKeyRing = Boolean(evalRes.configured);
      if (ringWrap) ringWrap.hidden = !hasApiKeyRing;
      if (keyIcon) keyIcon.hidden = hasApiKeyRing;
      badgeQuota.setAttribute('data-mode', 'apikey');
      badgeQuota.setAttribute('data-ring', hasApiKeyRing ? 'on' : 'off');
      badgeQuota.setAttribute('data-tone', evalRes.tone || 'normal');
      if (hasApiKeyRing && ringFill) {
        const frac = typeof evalRes.remainingFraction === 'number' ? evalRes.remainingFraction : 0;
        const usedLen = Math.max(0, Math.min(QUOTA_RING_CIRCUMFERENCE, frac * QUOTA_RING_CIRCUMFERENCE));
        ringFill.setAttribute('stroke-dasharray', `${usedLen.toFixed(2)} ${QUOTA_RING_CIRCUMFERENCE.toFixed(2)}`);
      }
      lastQuotaPillWideText = evalRes.pillText;
      lastQuotaPillCompactText = evalRes.compactPillText;
      syncQuotaBadgeText();
      badgeQuota.hidden = Boolean(evalRes.hidden);

      if (overQuotaBtn) {
        overQuotaBtn.hidden = Boolean(evalRes.hidden);
        if (overQuotaLbl) overQuotaLbl.textContent = `API Key (${slot.displayMask})`;
        if (overQuotaVal) overQuotaVal.textContent = evalRes.pillText;
      }

      tipEl?.setAttribute('data-quota-tone', evalRes.tone || 'normal');
      const restartNote = quotaHostState.apiKeyStatus?.restartMessage ? ' · 通道已变更（待重启生效）' : '';
      if (evalRes.configured) {
        const anchorAtText = evalRes.anchorAt && typeof formatResetTimeZh === 'function'
          ? formatResetTimeZh(new Date(evalRes.anchorAt).toISOString())
          : evalRes.anchorDate;
        const pctTag = typeof evalRes.remainingPct === 'number' ? `${evalRes.remainingPct}% · ` : '';
        setTooltipContent('quota', {
          title: `API Key 余额锚点（${slot.displayMask}）`,
          pct: `预估剩余 ${evalRes.pillText}（${pctTag}校准后已扣 $${evalRes.spentUSD.toFixed(2)}）`,
          detail: `基准 $${evalRes.anchorUSD.toFixed(2)}${anchorAtText ? `（${anchorAtText}）` : ''} · 预警线 $${evalRes.warnUSD.toFixed(2)}${restartNote}`
        });
      } else {
        setTooltipContent('quota', {
          title: `API Key 模式（${slot.displayMask}）`,
          pct: '点击设定基准余额或切换计费通道',
          detail: `按 Key 尾号独立分槽，仅计 Gemini 模型实付价实时倒扣${restartNote}`
        });
      }

      if (pTitle) pTitle.textContent = 'API Key 余额与预警';
      if (pPill) {
        pPill.textContent = slot.displayMask;
        pPill.title = slot.displayMask;
        pPill.hidden = false;
      }
      if (pRefresh) pRefresh.hidden = true;
      if (viewSub) viewSub.hidden = true;
      if (viewTeam) viewTeam.hidden = true;
      if (viewAk) viewAk.hidden = false;

      const statsWrap = el('ak-stats-wrap');
      const statRem = el('ak-stat-rem');
      const statSpent = el('ak-stat-spent');
      const statAnchor = el('ak-stat-anchor');
      const calibMeta = el('ak-calib-meta');
      if (statsWrap) statsWrap.hidden = !evalRes.configured;
      if (evalRes.configured) {
        if (statRem) {
          statRem.textContent = evalRes.pillText;
          statRem.className = evalRes.tone === 'danger'
            ? 'key-stat-val ak-stats-val-danger'
            : (evalRes.tone === 'warn' ? 'key-stat-val ak-stats-val-warn' : 'key-stat-val');
        }
        if (statSpent) statSpent.textContent = `$${evalRes.spentUSD.toFixed(2)}`;
        if (statAnchor) statAnchor.textContent = `$${evalRes.anchorUSD.toFixed(2)}`;
        const tStr = evalRes.anchorAt && typeof formatResetTimeZh === 'function'
          ? formatResetTimeZh(new Date(evalRes.anchorAt).toISOString())
          : evalRes.anchorDate;
        if (calibMeta) {
          calibMeta.textContent = `校准于 ${tStr || '今日'} · 尾号 ${slot.displayMask}（按唯一轮次仅计 Gemini 实付价）`;
        }
      } else if (calibMeta) {
        calibMeta.textContent = `当前激活 ${slot.displayMask} · 填入余额或预算上限后按唯一轮次仅计 Gemini 实付价倒扣；也可「顶栏隐藏」。`;
      }
      renderPendingRestartBanner();
      renderChannelSwitcher(null, null);
      return;
    }

    if (reopenBtn) reopenBtn.hidden = true;
    const currentModel = state.latest?.rawModel || state.latest?.model || '';
    const normQuota = typeof normalizeQuotaSummary === 'function'
      ? normalizeQuotaSummary(quotaHostState.quotaSummary, {
          currentModel,
          cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs,
          nowMs: Date.now()
        })
      : { hasQuota: false, groups: [] };

    if (!normQuota.hasQuota) {
      const teamProfile = getActiveTeamProfile();
      if (teamProfile && teamProfile.active) {
        if (teamProfile.slotId && formBoundSlotId !== teamProfile.slotId) {
          populateTeamInputsFromActiveSlot(teamProfile);
        }
        const tEntry = teamProfile.slotId ? (apiKeyLedgerStore.slots[teamProfile.slotId] || null) : null;
        const evalTeam = typeof evaluateTeamQuotaPool === 'function'
          ? evaluateTeamQuotaPool(tEntry, teamProfile, Date.now())
          : {
              configured: true,
              capCleared: false,
              hidden: false,
              capUSD: teamProfile.defaultCapUSD || 600,
              warnPct: 20,
              carbonWeight: 1,
              rawSpentUSD: 0,
              weightedSpentUSD: 0,
              carbonSpentUSD: 0,
              neonSpentUSD: 0,
              otherSpentUSD: 0,
              remainingUSD: teamProfile.defaultCapUSD || 600,
              remainingFraction: 1,
              remainingPct: 100,
              tone: 'normal',
              pillText: '7d 100%',
              compactPillText: '100%',
              countdownCompact: '',
              countdownSpaced: '',
              resetTimeZh: '',
              lastExhaustion: null
            };

        if (reopenBtn) {
          reopenBtn.hidden = !evalTeam.hidden;
          if (evalTeam.hidden) reopenBtn.textContent = '团队配额';
        }
        if (panelOpenQuotaBtn) {
          panelOpenQuotaBtn.hidden = false;
          panelOpenQuotaBtn.textContent = '团队池';
        }
        if (ringWrap) ringWrap.hidden = false;
        if (keyIcon) keyIcon.hidden = true;
        badgeQuota.setAttribute('data-mode', 'team');
        badgeQuota.setAttribute('data-ring', 'on');
        badgeQuota.setAttribute('data-tone', evalTeam.tone || 'normal');
        if (ringFill) {
          const frac = typeof evalTeam.remainingFraction === 'number' ? evalTeam.remainingFraction : 0;
          const usedLen = Math.max(0, Math.min(QUOTA_RING_CIRCUMFERENCE, frac * QUOTA_RING_CIRCUMFERENCE));
          ringFill.setAttribute('stroke-dasharray', `${usedLen.toFixed(2)} ${QUOTA_RING_CIRCUMFERENCE.toFixed(2)}`);
        }
        const hotPending = isTeamHotReloadPendingRestart();
        lastQuotaPillWideText = hotPending ? '团队池' : evalTeam.pillText;
        lastQuotaPillCompactText = hotPending ? '团队' : evalTeam.compactPillText;
        syncQuotaBadgeText();
        badgeQuota.hidden = Boolean(evalTeam.hidden);

        if (overQuotaBtn) {
          overQuotaBtn.hidden = Boolean(evalTeam.hidden);
          if (overQuotaLbl) overQuotaLbl.textContent = `团队池 (${teamProfile.displayDomain})`;
          if (overQuotaVal) overQuotaVal.textContent = evalTeam.pillText;
        }

        const splitParts = [];
        if (evalTeam.carbonSpentUSD > 0.004) splitParts.push(`Carbon $${evalTeam.carbonSpentUSD.toFixed(2)}`);
        if (evalTeam.neonSpentUSD > 0.004) splitParts.push(`Neon $${evalTeam.neonSpentUSD.toFixed(2)}`);
        if (evalTeam.otherSpentUSD > 0.004) splitParts.push(`其他 $${evalTeam.otherSpentUSD.toFixed(2)}`);
        const splitText = splitParts.length > 0 ? splitParts.join(' · ') : '暂无新增调用';

        tipEl?.setAttribute('data-quota-tone', evalTeam.tone || 'normal');
        const restartNote = quotaHostState.apiKeyStatus?.restartMessage ? ' · 通道已变更（待重启生效）' : '';
        const resetCountdownSuffix = evalTeam.countdownSpaced
          ? `${evalTeam.countdownSpaced} 后重置${evalTeam.resetTimeZh ? ` (${evalTeam.resetTimeZh})` : ''}`
          : '';
        const tierLabel = teamProfile.tierName || teamProfile.displayDomain || 'Gemini Team';
        if (evalTeam.configured && evalTeam.capUSD != null) {
          const shownSpent = evalTeam.carbonWeight === 3 ? evalTeam.weightedSpentUSD : evalTeam.rawSpentUSD;
          const detailSegs = [];
          if (resetCountdownSuffix) detailSegs.push(`7d：${resetCountdownSuffix}`);
          detailSegs.push(`已用 $${shownSpent.toFixed(2)} / $${evalTeam.capUSD.toFixed(0)}`);
          setTooltipContent('quota', {
            title: `Gemini Models · ${tierLabel}`,
            pct: `7d ${evalTeam.remainingPct}% 剩余`,
            detail: detailSegs.join(' · ') + restartNote
          });
        } else {
          setTooltipContent('quota', {
            title: `Gemini Models · ${tierLabel}`,
            pct: `7d 已用 $${evalTeam.rawSpentUSD.toFixed(2)}`,
            detail: `${resetCountdownSuffix ? `7d：${resetCountdownSuffix} · ` : ''}${splitText}${restartNote}`
          });
        }

        if (pTitle) pTitle.textContent = '订阅配额水位';
        if (pPill) {
          const teamPillLabel = teamProfile.email || quotaHostState.accountEmail || teamProfile.displayDomain || '';
          pPill.textContent = teamPillLabel;
          pPill.title = teamPillLabel;
          pPill.hidden = !teamPillLabel;
        }
        if (pRefresh) {
          pRefresh.hidden = false;
          pRefresh.disabled = quotaHostState.busy;
          pRefresh.textContent = quotaHostState.busy ? '刷新中' : '刷新';
        }
        if (viewSub) viewSub.hidden = true;
        if (viewAk) viewAk.hidden = true;
        if (viewTeam) viewTeam.hidden = false;

        const tmBucketLbl = el('tm-bucket-lbl');
        const tmBucketPct = el('tm-bucket-pct');
        const tmBarFill = el('tm-bar-fill');
        const tmRem = el('tm-stat-rem');
        const tmSpentLbl = el('tm-stat-spent-lbl');
        const tmSpent = el('tm-stat-spent');
        const tmCap = el('tm-stat-cap');
        const tmMeta = el('tm-breakdown-meta');
        const tmExBar = el('tm-exhausted-bar');

        if (tmBucketLbl) {
          tmBucketLbl.textContent = resetCountdownSuffix ? `7 天周配额 · ${resetCountdownSuffix}` : '7 天周配额';
        }
        if (evalTeam.configured && evalTeam.capUSD != null) {
          if (tmBucketPct) {
            tmBucketPct.textContent = `${evalTeam.remainingPct}% 剩余`;
            tmBucketPct.setAttribute('data-tone', evalTeam.tone || 'normal');
          }
          if (tmBarFill) {
            tmBarFill.setAttribute('data-tone', evalTeam.tone || 'normal');
            tmBarFill.style.width = `${Math.max(0, Math.min(100, evalTeam.remainingPct))}%`;
          }
          const remAbs = Math.abs(evalTeam.remainingUSD);
          const remFmt = remAbs >= 100 ? remAbs.toFixed(0) : remAbs.toFixed(2);
          if (tmRem) {
            tmRem.textContent = `${evalTeam.remainingUSD < 0 ? '-$' : '$'}${remFmt}`;
            tmRem.className = evalTeam.tone === 'danger'
              ? 'key-stat-val ak-stats-val-danger'
              : (evalTeam.tone === 'warn' ? 'key-stat-val ak-stats-val-warn' : 'key-stat-val');
          }
          if (tmCap) tmCap.textContent = `$${evalTeam.capUSD.toFixed(0)}`;
        } else {
          if (tmBucketPct) {
            tmBucketPct.textContent = `$${evalTeam.rawSpentUSD.toFixed(2)} 已用`;
            tmBucketPct.setAttribute('data-tone', 'normal');
          }
          if (tmBarFill) {
            const pctFill = Math.round((typeof evalTeam.remainingFraction === 'number' ? evalTeam.remainingFraction : 0) * 100);
            tmBarFill.setAttribute('data-tone', 'normal');
            tmBarFill.style.width = `${Math.max(0, Math.min(100, pctFill))}%`;
          }
          if (tmRem) {
            tmRem.textContent = '仅计已用';
            tmRem.className = 'key-stat-val';
          }
          if (tmCap) tmCap.textContent = '未设顶';
        }
        if (tmSpentLbl) {
          tmSpentLbl.textContent = evalTeam.carbonWeight === 3 ? '3× 池折算' : '本轮已用';
        }
        if (tmSpent) {
          const shownSpent = evalTeam.carbonWeight === 3 ? evalTeam.weightedSpentUSD : evalTeam.rawSpentUSD;
          tmSpent.textContent = `$${shownSpent.toFixed(2)}`;
        }
        if (tmMeta) {
          if (hotPending) {
            tmMeta.textContent = '已升级至 v3.6.0，完整重启一次客户端后自动开启团队配额池独立记账。';
          } else if (teamProfile.identityPending) {
            tmMeta.textContent = '正在向宿主同步组织域名以绑定独立账本…';
          } else {
            const rawCross = evalTeam.carbonWeight === 3 ? `（1× 原价 $${evalTeam.rawSpentUSD.toFixed(2)}）` : '';
            tmMeta.textContent = `本轮构成：${splitText}${rawCross}`;
          }
        }
        const pendingDisable = Boolean(teamProfile.identityPending || hotPending);
        for (const btnId of ['tm-save-btn', 'tm-reset-cycle-btn', 'tm-hide-btn', 'tm-weight-1', 'tm-weight-3']) {
          const b = el(btnId);
          if (b) b.disabled = pendingDisable;
        }
        if (tmExBar) {
          const ex = evalTeam.lastExhaustion;
          if (ex && ex.capturedAt) {
            const exTime = typeof formatResetTimeZh === 'function'
              ? formatResetTimeZh(new Date(ex.capturedAt).toISOString())
              : ex.dateKey;
            const exParts = [];
            if (ex.carbonSpentUSD > 0.004) exParts.push(`Carbon $${ex.carbonSpentUSD.toFixed(2)}`);
            if (ex.neonSpentUSD > 0.004) exParts.push(`Neon $${ex.neonSpentUSD.toFixed(2)}`);
            if (ex.otherSpentUSD > 0.004) exParts.push(`其他 $${ex.otherSpentUSD.toFixed(2)}`);
            tmExBar.textContent = `实测触顶留痕（${exTime || '近期'}）：1× 累计 $${ex.rawSpentUSD.toFixed(2)}${exParts.length ? `（${exParts.join(' · ')}）` : ''}`;
            tmExBar.hidden = false;
          } else {
            tmExBar.textContent = '';
            tmExBar.hidden = true;
          }
        }
        el('tm-weight-1')?.setAttribute('data-active', String(evalTeam.carbonWeight !== 3));
        el('tm-weight-3')?.setAttribute('data-active', String(evalTeam.carbonWeight === 3));

        renderPendingRestartBanner();
        renderChannelSwitcher(normQuota, teamProfile);
        return;
      }

      const hasRememberedAccounts = Object.keys(accountQuotaStore?.accounts || {}).length > 0 ||
        Object.keys(apiKeyLedgerStore?.slots || {}).some(k => typeof isTeamSlotId === 'function' ? isTeamSlotId(k) : String(k).startsWith('team:'));
      const canShowChannelEntry = hasRememberedAccounts || (canUseChannelSwitcher() && (
        vaultState.encryptionAvailable ||
        vaultState.items.length > 0 ||
        Boolean(quotaHostState.apiKeyStatus?.restartMessage)
      ));
      badgeQuota.hidden = true;
      if (overQuotaBtn) overQuotaBtn.hidden = true;
      if (panelOpenQuotaBtn) {
        panelOpenQuotaBtn.hidden = !canShowChannelEntry;
        if (canShowChannelEntry) panelOpenQuotaBtn.textContent = '通道';
      }
      if (!el('panel-quota')?.hidden) {
        if (pTitle) pTitle.textContent = '订阅配额水位';
        if (pPill) {
          const subEmptyPill = quotaHostState.accountEmail || quotaHostState.userTier?.name || '';
          pPill.textContent = subEmptyPill;
          pPill.title = subEmptyPill;
          pPill.hidden = !subEmptyPill;
        }
        if (pRefresh) pRefresh.hidden = false;
        if (viewSub) viewSub.hidden = false;
        if (viewTeam) viewTeam.hidden = true;
        if (viewAk) viewAk.hidden = true;
        const listEl = el('quota-groups-list');
        if (listEl) {
          listEl.replaceChildren();
          const emptyEl = document.createElement('div');
          emptyEl.className = 'q-empty';
          emptyEl.textContent = quotaHostState.busy ? '正在向宿主读取订阅配额…' : '当前未检测到可用的账号订阅配额信息。';
          listEl.appendChild(emptyEl);
        }
      }
      renderPendingRestartBanner();
      renderChannelSwitcher(normQuota, null);
      return;
    }

    if (ringWrap) ringWrap.hidden = false;
    if (keyIcon) keyIcon.hidden = true;
    badgeQuota.setAttribute('data-mode', 'subscription');
    badgeQuota.setAttribute('data-ring', 'on');
    badgeQuota.setAttribute('data-tone', normQuota.tone || 'normal');
    if (ringFill) {
      const usedLen = Math.max(0, Math.min(QUOTA_RING_CIRCUMFERENCE, normQuota.remainingFraction * QUOTA_RING_CIRCUMFERENCE));
      ringFill.setAttribute('stroke-dasharray', `${usedLen.toFixed(2)} ${QUOTA_RING_CIRCUMFERENCE.toFixed(2)}`);
    }
    lastQuotaPillWideText = normQuota.pillText;
    lastQuotaPillCompactText = normQuota.compactPillText;
    syncQuotaBadgeText();
    badgeQuota.hidden = false;

    if (overQuotaBtn) {
      overQuotaBtn.hidden = false;
      if (overQuotaLbl) overQuotaLbl.textContent = '订阅配额';
      if (overQuotaVal) overQuotaVal.textContent = normQuota.pillText;
    }
    if (panelOpenQuotaBtn) {
      panelOpenQuotaBtn.hidden = false;
      panelOpenQuotaBtn.textContent = '配额';
    }

    const ag = normQuota.activeGroup;
    const tierName = quotaHostState.userTier?.name || ANTIGRAVITY_TOKEN_DATA.userTier?.name || '';
    const pctParts = ag.buckets.map(b => `${b.shortLabel || b.fullLabel} ${b.remainingPct}%`);
    const detailParts = ag.buckets
      .filter(b => b.countdownSpaced)
      .map(b => `${b.shortLabel || b.fullLabel}：${b.countdownSpaced} 后重置${b.resetTimeZh ? ` (${b.resetTimeZh.split(' ')[1] || b.resetTimeZh})` : ''}`);
    const restartNote = quotaHostState.apiKeyStatus?.restartMessage ? ' · 已切至 API Key（待重启生效）' : '';
    tipEl?.setAttribute('data-quota-tone', normQuota.tone || 'normal');
    setTooltipContent('quota', {
      title: `${ag.displayName}${tierName ? ` · ${tierName}` : ''}`,
      pct: pctParts.join(' · ') + ' 剩余',
      detail: detailParts.join(' · ') + restartNote
    });

    if (pTitle) pTitle.textContent = '订阅配额水位';
    if (pPill) {
      const subPillLabel = quotaHostState.accountEmail || tierName || '';
      if (subPillLabel) {
        pPill.textContent = subPillLabel;
        pPill.title = subPillLabel;
        pPill.hidden = false;
      } else {
        pPill.textContent = '';
        pPill.title = '';
        pPill.hidden = true;
      }
    }
    if (pRefresh) {
      pRefresh.hidden = false;
      pRefresh.disabled = quotaHostState.busy;
      pRefresh.textContent = quotaHostState.busy ? '刷新中' : '刷新';
    }
    if (viewSub) viewSub.hidden = false;
    if (viewTeam) viewTeam.hidden = true;
    if (viewAk) viewAk.hidden = true;

    const pQuota = el('panel-quota');
    if ((rebuildList || (pQuota && !pQuota.hidden)) && el('quota-groups-list')) {
      const listEl = el('quota-groups-list');
      listEl.replaceChildren();
      for (const grp of normQuota.groups) {
        const gEl = document.createElement('div');
        gEl.className = 'q-group';
        const hdr = document.createElement('div');
        hdr.className = 'q-group-hdr';
        const nameWrap = document.createElement('span');
        nameWrap.className = 'q-group-name';
        if (ag && grp.groupId === ag.groupId) {
          const dot = document.createElement('span');
          dot.className = 'q-active-dot';
          dot.title = '当前活动模型池';
          nameWrap.appendChild(dot);
        }
        const nameTxt = document.createElement('span');
        nameTxt.textContent = grp.displayName;
        nameWrap.appendChild(nameTxt);
        hdr.appendChild(nameWrap);
        gEl.appendChild(hdr);

        for (const b of grp.buckets) {
          const bWrap = document.createElement('div');
          bWrap.className = 'q-bucket';
          const topRow = document.createElement('div');
          topRow.className = 'q-bucket-top';
          const lbl = document.createElement('span');
          lbl.className = 'q-bucket-lbl';
          const resetHint = b.countdownSpaced
            ? ` · ${b.countdownSpaced} 后重置${b.resetTimeZh ? ` (${b.resetTimeZh})` : ''}`
            : '';
          lbl.textContent = `${b.fullLabel}${resetHint}`;
          const pctSpan = document.createElement('span');
          pctSpan.className = 'q-bucket-pct';
          pctSpan.setAttribute('data-tone', b.tone);
          pctSpan.textContent = `${b.remainingPct}% 剩余`;
          topRow.appendChild(lbl);
          topRow.appendChild(pctSpan);

          const barTrack = document.createElement('div');
          barTrack.className = 'q-bar-track';
          const barFillEl = document.createElement('div');
          barFillEl.className = 'q-bar-fill';
          barFillEl.setAttribute('data-tone', b.tone);
          barFillEl.style.width = `${Math.max(0, Math.min(100, b.remainingPct))}%`;
          barTrack.appendChild(barFillEl);

          bWrap.appendChild(topRow);
          bWrap.appendChild(barTrack);
          gEl.appendChild(bWrap);
        }
        listEl.appendChild(gEl);
      }
    }
    renderPendingRestartBanner();
    renderChannelSwitcher(normQuota, null);
  }

  function applyQuotaStatusPayload(payload) {
    if (!payload || typeof payload !== 'object') return false;
    quotaHostState.loaded = true;
    quotaHostState.lastSyncAt = Date.now();
    if (payload.ledgerStore && typeof payload.ledgerStore === 'object') {
      adoptAuthoritativeLedgerStore(payload.ledgerStore);
    }
    if (payload.accountQuotas && typeof payload.accountQuotas === 'object') {
      adoptAuthoritativeAccountQuotas(payload.accountQuotas);
    }
    if (payload.vault && typeof payload.vault === 'object') {
      applyVaultStateSnapshot(payload.vault);
    }
    if (payload.runningSlot && typeof payload.runningSlot === 'object') {
      quotaHostState.runningSlot = payload.runningSlot;
    }
    if (payload.apiKeyStatus && typeof payload.apiKeyStatus === 'object' && !payload.apiKeyStatus.statusUnknown) {
      quotaHostState.apiKeyStatus = payload.apiKeyStatus;
      if (!payload.runningSlot && !payload.apiKeyStatus.restartMessage) {
        if (payload.apiKeyStatus.active) {
          const s = typeof resolveApiKeySlotId === 'function' ? resolveApiKeySlotId(payload.apiKeyStatus) : { slotId: 'default', suffix: '', displayMask: '当前 Key' };
          quotaHostState.runningSlot = {
            active: true,
            slotId: s.slotId,
            savedKeyLength: Math.max(0, Number(payload.apiKeyStatus.savedKeyLength) || 0),
            savedKeySuffix: String(payload.apiKeyStatus.savedKeySuffix || ''),
            displayMask: s.displayMask
          };
        } else {
          quotaHostState.runningSlot = { active: false, slotId: '', savedKeyLength: 0, savedKeySuffix: '', displayMask: '' };
        }
      }
    }
    const prevEmail = quotaHostState.accountEmail;
    const prevDomain = quotaHostState.accountDomain;
    const prevTierId = quotaHostState.userTier?.id || '';
    if ('userTier' in payload && (!payload.stale || payload.userTier != null)) {
      quotaHostState.userTier = payload.userTier || null;
      ANTIGRAVITY_TOKEN_DATA.userTier = payload.userTier || null;
    }
    if ('accountEmail' in payload && (!payload.stale || Boolean(payload.accountEmail))) {
      quotaHostState.accountEmail = normalizeEmailSafe(payload.accountEmail);
    }
    if ('accountDomain' in payload && (!payload.stale || Boolean(payload.accountDomain))) {
      quotaHostState.accountDomain = typeof payload.accountDomain === 'string' ? payload.accountDomain : '';
    } else if ('accountEmail' in payload && quotaHostState.accountEmail && !payload.stale) {
      const at = quotaHostState.accountEmail.lastIndexOf('@');
      quotaHostState.accountDomain = at >= 0 ? quotaHostState.accountEmail.slice(at + 1) : '';
    }
    const identityChanged = Boolean(
      (quotaHostState.accountEmail && prevEmail && quotaHostState.accountEmail !== prevEmail) ||
      (quotaHostState.accountDomain && prevDomain && quotaHostState.accountDomain !== prevDomain) ||
      ((quotaHostState.userTier?.id || '') && prevTierId && (quotaHostState.userTier?.id || '') !== prevTierId)
    );
    if ('quotaSummary' in payload && (!payload.stale || payload.quotaSummary != null || identityChanged)) {
      quotaHostState.quotaSummary = payload.quotaSummary;
    }
    if (Array.isArray(payload.cascadeModelConfigs) && payload.cascadeModelConfigs.length > 0) {
      ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs = payload.cascadeModelConfigs;
    } else if (identityChanged && Array.isArray(ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs) && ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs.length > 0) {
      ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs = ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs.map(cfg => {
        if (!cfg || typeof cfg !== 'object' || !('quotaInfo' in cfg)) return cfg;
        const { quotaInfo, ...rest } = cfg;
        return rest;
      });
    }
    if (
      !payload.stale &&
      !quotaHostState.apiKeyStatus?.active &&
      !quotaHostState.apiKeyStatus?.statusUnknown &&
      quotaHostState.accountEmail &&
      typeof upsertAccountQuotaSnapshot === 'function'
    ) {
      const up = upsertAccountQuotaSnapshot(accountQuotaStore, {
        accountEmail: quotaHostState.accountEmail,
        accountDomain: quotaHostState.accountDomain,
        userTier: quotaHostState.userTier || ANTIGRAVITY_TOKEN_DATA.userTier,
        quotaSummary: quotaHostState.quotaSummary,
        teamProfile: getActiveTeamProfile(),
        apiKeyStatus: getRunningApiKeyStatusForFallback(),
        cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs,
        stale: false,
        nowMs: Date.now()
      });
      if (up?.mutated) {
        accountQuotaStore = up.store;
        persistLocalFallbackAccountQuotas();
      }
    }
    reconcileActiveApiKeySpend();
    renderQuotaCapsuleAndPanel(true);
    flushPendingTeamExhaustion();
    return true;
  }

  async function syncQuotaStatus(force = false) {
    if (state.disposed || quotaHostState.busy) return;
    quotaHostState.busy = true;
    try {
      if (typeof window !== 'undefined' && typeof window.contextMeterAPI?.getQuotaStatus === 'function') {
        const res = await window.contextMeterAPI.getQuotaStatus(Boolean(force));
        if (res?.teamLedgerSupported === true) {
          quotaHostState.teamLedgerSupported = true;
        }
        if (res?.ledgerStore && typeof res.ledgerStore === 'object') {
          adoptAuthoritativeLedgerStore(res.ledgerStore);
        }
        if (res?.accountQuotas && typeof res.accountQuotas === 'object') {
          adoptAuthoritativeAccountQuotas(res.accountQuotas);
        }
        if (res?.vault && typeof res.vault === 'object') {
          applyVaultStateSnapshot(res.vault);
        }
        if (res?.runningSlot && typeof res.runningSlot === 'object') {
          quotaHostState.runningSlot = res.runningSlot;
        }
        if (res?.ok) {
          const data = typeof res.json === 'string' ? JSON.parse(res.json) : res.data;
          if (data) {
            const needsHotReloadEmailEnrich = !data.stale &&
              !data.apiKeyStatus?.active &&
              !data.apiKeyStatus?.statusUnknown &&
              !data.accountEmail &&
              res?.accountQuotas === undefined;
            if (needsHotReloadEmailEnrich) {
              try {
                const csrf = window.__APP_CONFIG__?.csrfToken || '';
                if (csrf && typeof fetch === 'function') {
                  const usResp = await fetch('/exa.language_server_pb.LanguageServerService/GetUserStatus', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      'Connect-Protocol-Version': '1',
                      'x-codeium-csrf-token': csrf
                    },
                    body: '{}'
                  });
                  if (usResp.ok) {
                    const usJson = await usResp.json();
                    const normEmail = normalizeEmailSafe(usJson?.userStatus?.email);
                    if (normEmail) {
                      data.accountEmail = normEmail;
                      const at = normEmail.lastIndexOf('@');
                      if (at >= 0) data.accountDomain = normEmail.slice(at + 1);
                    } else {
                      const rawEmail = String(usJson?.userStatus?.email || '').trim().toLowerCase();
                      const at = rawEmail.lastIndexOf('@');
                      if (at >= 0) data.accountDomain = rawEmail.slice(at + 1);
                    }
                  }
                }
              } catch {}
            }
            applyQuotaStatusPayload(data);
            quotaHostState.error = '';
            return;
          }
        }
      }
      const csrf = typeof window !== 'undefined' ? window.__APP_CONFIG__?.csrfToken : '';
      if (csrf && typeof fetch === 'function') {
        const headers = {
          'Content-Type': 'application/json',
          'Connect-Protocol-Version': '1',
          'x-codeium-csrf-token': csrf
        };
        let degraded = false;
        let apiKeyStatus = { active: false, hasSavedKey: false, supported: false, savedKeyLength: 0, savedKeySuffix: '', errorMessage: '', restartMessage: '' };
        try {
          const akResp = await fetch('/exa.language_server_pb.LanguageServerService/GetGeminiApiKeyStatus', {
            method: 'POST',
            headers,
            body: '{}'
          });
          if (akResp.ok) {
            const akJson = await akResp.json();
            if (akJson && typeof akJson === 'object') {
              apiKeyStatus = {
                active: Boolean(akJson.active),
                hasSavedKey: Boolean(akJson.hasSavedKey),
                supported: akJson.supported !== false,
                savedKeyLength: Math.max(0, Number(akJson.savedKeyLength) || 0),
                savedKeySuffix: typeof akJson.savedKeySuffix === 'string' ? akJson.savedKeySuffix.trim() : '',
                errorMessage: typeof akJson.errorMessage === 'string' ? akJson.errorMessage : '',
                restartMessage: typeof akJson.restartMessage === 'string' ? akJson.restartMessage : ''
              };
            }
          } else if (akResp.status !== 404) {
            degraded = true;
            apiKeyStatus.statusUnknown = true;
          }
        } catch {
          degraded = true;
          apiKeyStatus.statusUnknown = true;
        }
        let quotaSummary = quotaHostState.quotaSummary;
        let userTier = quotaHostState.userTier;
        let accountEmail = quotaHostState.accountEmail;
        let accountDomain = quotaHostState.accountDomain;
        if (!apiKeyStatus.active && !apiKeyStatus.statusUnknown) {
          let freshQuota = null;
          let hasFreshQuota = false;
          let freshUserTier = null;
          let freshEmail = '';
          let freshDomain = '';
          let hasFreshMeta = false;
          try {
            const qResp = await fetch('/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary', {
              method: 'POST',
              headers,
              body: JSON.stringify({ forceRefresh: Boolean(force) })
            });
            if (qResp.ok) {
              const qJson = await qResp.json();
              freshQuota = qJson?.response || qJson || null;
              hasFreshQuota = true;
            } else if (qResp.status === 404) {
              freshQuota = null;
              hasFreshQuota = true;
            } else {
              degraded = true;
            }
          } catch {
            degraded = true;
          }
          try {
            const uResp = await fetch('/exa.language_server_pb.LanguageServerService/GetUserStatus', {
              method: 'POST',
              headers,
              body: '{}'
            });
            if (uResp.ok) {
              const uJson = await uResp.json();
              const us = uJson?.userStatus;
              if (us?.userTier) {
                freshUserTier = { id: us.userTier.id || '', name: us.userTier.name || '' };
              }
              const normEmail = normalizeEmailSafe(us?.email);
              if (normEmail) {
                freshEmail = normEmail;
                const at = normEmail.lastIndexOf('@');
                if (at >= 0) freshDomain = normEmail.slice(at + 1);
              } else {
                const rawEmail = String(us?.email || '').trim().toLowerCase();
                const at = rawEmail.lastIndexOf('@');
                if (at >= 0) freshDomain = rawEmail.slice(at + 1);
              }
              hasFreshMeta = true;
            } else if (uResp.status === 404) {
              hasFreshMeta = true;
            } else {
              degraded = true;
            }
          } catch {
            degraded = true;
          }
          const prevEmail = normalizeEmailSafe(quotaHostState.accountEmail);
          const emailChanged = Boolean(hasFreshMeta && freshEmail !== prevEmail);
          if (hasFreshMeta) {
            userTier = freshUserTier;
            accountEmail = freshEmail;
            accountDomain = freshDomain;
          }
          if (hasFreshQuota && hasFreshMeta) {
            quotaSummary = freshQuota;
          } else if (hasFreshMeta && emailChanged) {
            quotaSummary = null;
          }
        }
        applyQuotaStatusPayload({
          apiKeyStatus,
          quotaSummary,
          userTier,
          accountEmail,
          accountDomain,
          stale: degraded
        });
        quotaHostState.error = '';
      }
    } catch (e) {
      quotaHostState.error = e?.message || '读取失败';
    } finally {
      quotaHostState.busy = false;
      renderQuotaCapsuleAndPanel(false);
    }
  }

  // 当前会话所属主会话（子代理 / swarm worker / btw 会话映射到根会话）
  function rootIdOf(convId) {
    if (!convId) return null;
    const c2r = ANTIGRAVITY_TOKEN_DATA.childToRoot || {};
    let cur = convId;
    for (let i = 0; i < 8 && c2r[cur] && c2r[cur] !== cur; i++) cur = c2r[cur];
    return cur;
  }

  function rollupCost(r, kind) {
    if (!r) return 0;
    const isStd = pricingMode === 'standard';
    const actual = Number(r[`${kind}CostUSD`]) || 0;
    const retail = Number(r[`${kind}RetailCostUSD`]);
    return isStd && Number.isFinite(retail) && retail > 0 ? retail : actual;
  }

  // 主会话排行：标题（纯文本节点，防注入）· +N 子代理 · Tokens · $ 等值
  function renderTopSessions() {
    const wrap = el('top-sessions');
    const list = el('top-sessions-list');
    const meta = el('top-sessions-meta');
    const more = el('top-sessions-more');
    if (!wrap || !list) return;
    const sessions = Array.isArray(ANTIGRAVITY_TOKEN_DATA.topSessions) ? ANTIGRAVITY_TOKEN_DATA.topSessions.slice() : [];
    const valid = sessions.filter(s => s && (Number(s.totalTokens) > 0 || Number(s.totalCostUSD) > 0));
    if (valid.length === 0) {
      wrap.hidden = true;
      list.replaceChildren();
      return;
    }
    valid.sort((a, b) => rollupCost(b, 'total') - rollupCost(a, 'total'));
    const sum = ANTIGRAVITY_TOKEN_DATA.summary || {};
    if (meta) {
      meta.textContent = sum.rootSessionCount != null
        ? `${sum.rootSessionCount} 主会话 · ${Number(sum.subagentSessionCount) || 0} 子代理`
        : '';
    }
    const currentRoot = rootIdOf(state.route);
    const COLLAPSED = 5;
    const shown = topSessionsExpanded ? valid : valid.slice(0, COLLAPSED);
    list.replaceChildren();
    for (const s of shown) {
      const row = document.createElement('div');
      row.className = 'ts-row';
      if (currentRoot && s.rootId === currentRoot) row.setAttribute('data-current', 'true');
      const name = document.createElement('span');
      name.className = 'ts-name';
      const nameText = document.createElement('span');
      nameText.className = 'ts-name-text';
      const title = String(s.title || '').trim() || `会话 #${String(s.rootId || '').slice(0, 6)}`;
      nameText.textContent = title;
      name.title = title;
      name.appendChild(nameText);
      const sub = document.createElement('span');
      sub.className = 'ts-sub';
      const childCount = Number(s.childCount) || 0;
      sub.textContent = childCount > 0 ? `+${childCount} 子代理` : '';
      const tok = document.createElement('span');
      tok.className = 'ts-tok';
      tok.textContent = fmtYi(Number(s.totalTokens) || 0);
      const cost = document.createElement('span');
      cost.className = 'ts-cost';
      cost.textContent = `≈ ${fmtUSD(rollupCost(s, 'total'))}`;
      row.appendChild(name);
      row.appendChild(sub);
      row.appendChild(tok);
      row.appendChild(cost);
      list.appendChild(row);
    }
    if (more) {
      more.hidden = valid.length <= COLLAPSED;
      more.textContent = topSessionsExpanded ? '收起' : `展开全部 ${valid.length} 个`;
      more.setAttribute('aria-expanded', String(topSessionsExpanded));
    }
    wrap.hidden = false;
  }

  let historySyncBusy = false;
  let pendingHistoryForce = false;
  let initialWindowHistoryApplied = false;
  let legacyIpcDetected = false;
  async function syncTokenHistoryFromHost(force = false) {
    if (state.disposed) return;
    if (!initialWindowHistoryApplied && typeof window !== 'undefined' && window.__AGContextMeterHistory) {
      initialWindowHistoryApplied = true;
      applyTokenHistoryPayload(window.__AGContextMeterHistory);
    }
    if (!force && legacyIpcDetected) return;
    if (historySyncBusy) {
      if (force) pendingHistoryForce = true;
      return;
    }
    historySyncBusy = true;
    try {
      const live = typeof window !== 'undefined' ? window.__AGContextMeterLive : null;
      const hasIpc = typeof window !== 'undefined' && typeof window.contextMeterAPI?.getTokenHistory === 'function';
      let appliedLive = false;
      if (live?.port && (live.preferLive || !hasIpc)) {
        try {
          const r = await fetch(`http://127.0.0.1:${live.port}/token-history`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-AG-Context-Token': live.token },
            body: JSON.stringify({ force: Boolean(force) })
          });
          if (r.ok) {
            const j = await r.json();
            if (j?.ok && j.data) {
              applyTokenHistoryPayload(j.data);
              window.__AGContextMeterHistory = {
                ...j.data,
                ...(ANTIGRAVITY_TOKEN_DATA.pricingSchemaVersion ? { pricingSchemaVersion: ANTIGRAVITY_TOKEN_DATA.pricingSchemaVersion } : {}),
                dailyMap: ANTIGRAVITY_TOKEN_DATA.dailyMap,
                cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs,
                userTier: ANTIGRAVITY_TOKEN_DATA.userTier,
                ...(ANTIGRAVITY_TOKEN_DATA.sessionRollups ? {
                  sessionRollups: ANTIGRAVITY_TOKEN_DATA.sessionRollups,
                  childToRoot: ANTIGRAVITY_TOKEN_DATA.childToRoot || {},
                  topSessions: ANTIGRAVITY_TOKEN_DATA.topSessions || []
                } : {}),
                summary: ANTIGRAVITY_TOKEN_DATA.summary
              };
              appliedLive = true;
            }
          }
        } catch {}
      }
      if (!appliedLive && hasIpc) {
        const res = await window.contextMeterAPI.getTokenHistory(Boolean(force));
        if (res?.ledgerStore && typeof res.ledgerStore === 'object') {
          adoptAuthoritativeLedgerStore(res.ledgerStore);
        }
        const ipcData = res?.ok ? (typeof res.json === 'string' ? JSON.parse(res.json) : res.data) : null;
        if (ipcData) {
          const ipcHasRollups = Boolean(ipcData.sessionRollups && typeof ipcData.sessionRollups === 'object');
          if (ipcHasRollups) {
            legacyIpcDetected = false;
          } else if (ANTIGRAVITY_TOKEN_DATA.sessionRollups || (Number(ANTIGRAVITY_TOKEN_DATA.pricingSchemaVersion) || 0) >= 3) {
            // 未重启的 v2.9 主进程每次后台轮询都会用旧 schema 重写磁盘归档；检测到后跳过每 15 秒的自动后台 IPC
            legacyIpcDetected = true;
          }
          applyTokenHistoryPayload(ipcData);
          window.__AGContextMeterHistory = {
            ...ipcData,
            ...(ANTIGRAVITY_TOKEN_DATA.pricingSchemaVersion ? { pricingSchemaVersion: ANTIGRAVITY_TOKEN_DATA.pricingSchemaVersion } : {}),
            dailyMap: ANTIGRAVITY_TOKEN_DATA.dailyMap,
            cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs,
            userTier: ANTIGRAVITY_TOKEN_DATA.userTier,
            ...(ANTIGRAVITY_TOKEN_DATA.sessionRollups ? {
              sessionRollups: ANTIGRAVITY_TOKEN_DATA.sessionRollups,
              childToRoot: ANTIGRAVITY_TOKEN_DATA.childToRoot || {},
              topSessions: ANTIGRAVITY_TOKEN_DATA.topSessions || []
            } : {}),
            summary: ANTIGRAVITY_TOKEN_DATA.summary
          };
        }
      }
    } catch {}
    finally {
      historySyncBusy = false;
      if (pendingHistoryForce && !state.disposed) {
        pendingHistoryForce = false;
        void syncTokenHistoryFromHost(true);
      }
    }
  }

  function updateSummaryBar(dateKeys = []) {
    const sumTokensEl = el('h-sum-tokens');
    const sumNetEl = el('h-sum-net');
    const sumActiveAvgEl = el('h-sum-active-avg');
    const sumCostEl = el('h-sum-cost');
    if (!sumTokensEl || !sumCostEl) return;

    const win = computeTimelineWindow();
    const todayStr = formatLocalYmd(win.today);
    const agg = typeof calculateIntervalCost === 'function'
      ? calculateIntervalCost(ANTIGRAVITY_TOKEN_DATA.dailyMap, dateKeys, {
          todayStr,
          pricingMode,
          cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs
        })
      : {
          totalTokens: 0, netTokens: 0, cacheRatio: 0, activeDays: 0, activeDailyAverageTokens: 0,
          totalCostUSD: 0, inputCostUSD: 0, cacheCostUSD: 0, outputCostUSD: 0, cacheSavedUSD: 0, models: []
        };

    sumTokensEl.textContent = `${fmtYi(agg.totalTokens)} Tokens`;
    if (sumNetEl) {
      sumNetEl.textContent = agg.totalTokens > 0
        ? `净 ${fmtYi(agg.netTokens)} · 缓存 ${agg.cacheRatio}%`
        : '0 · 缓存 0%';
    }
    if (sumActiveAvgEl) {
      sumActiveAvgEl.textContent = agg.activeDays > 0
        ? `${fmtYi(agg.activeDailyAverageTokens)}/天 (${agg.activeDays}天)`
        : '0/天 (0天)';
    }
    sumCostEl.textContent = `≈ ${fmtUSD(agg.totalCostUSD)}`;

    const modelBar = el('cost-model-bar');
    const modelLegend = el('cost-model-legend');
    const ioText = el('cost-io-text');
    const savedPill = el('cost-saved-pill');
    const models = Array.isArray(agg.models) ? agg.models : [];

    if (modelBar) {
      modelBar.replaceChildren();
      if (models.length > 0 && agg.totalCostUSD > 0) {
        for (const m of models) {
          if (m.costUSD <= 0) continue;
          const seg = document.createElement('span');
          seg.className = 'cost-model-seg';
          seg.style.width = `${Math.max(1.5, (m.costUSD / agg.totalCostUSD) * 100).toFixed(1)}%`;
          seg.style.background = m.color || '#d97757';
          seg.title = `${m.label}: ${fmtUSD(m.costUSD)} (${m.sharePct}%)`;
          modelBar.appendChild(seg);
        }
      }
    }

    if (modelLegend) {
      if (models.length > 0 && agg.totalTokens > 0) {
        const top = models.slice(0, 4);
        const restUSD = models.slice(4).reduce((s, x) => s + (x.costUSD || 0), 0);
        const parts = top.map(m => `${m.shortLabel} ${fmtUSD(m.costUSD)} (${m.sharePct}%)`);
        if (restUSD >= 0.01) parts.push(`其余 ${fmtUSD(restUSD)}`);
        modelLegend.textContent = `构成：${parts.join(' · ')}`;
      } else {
        modelLegend.textContent = '构成：—';
      }
    }

    if (ioText) {
      ioText.textContent = `输入 ${fmtUSD(agg.inputCostUSD)} · 输出 ${fmtUSD(agg.outputCostUSD)} · 缓存 ${fmtUSD(agg.cacheCostUSD)}`;
    }
    if (savedPill) {
      savedPill.textContent = `缓存省 ${fmtUSD(agg.cacheSavedUSD)}`;
    }
  }

  function renderHeatmapGrid(forceRebuild = false) {
    const colsBox = el('h-grid-cols');
    const monthsBox = el('h-months');
    if (!colsBox || !monthsBox) return;
    const win = computeTimelineWindow();
    const todayKey = formatLocalYmd(win.today);

    // 自适应列排布：根据实际使用天数动态确定每列行数（3~7 行）与列数，铺满容器宽度且不预支未来月份空白
    const spanDays = Math.max(1, win.totalDays);
    const minDisplayDays = Math.max(21, spanDays);
    const rowsPerCol = minDisplayDays <= 36
      ? 3
      : (minDisplayDays <= 68 ? 4 : (minDisplayDays <= 120 ? 5 : (minDisplayDays <= 180 ? 6 : 7)));
    const numCols = Math.max(1, Math.ceil(minDisplayDays / rowsPerCol));
    const gridTotalCells = numCols * rowsPerCol;
    const gapPx = numCols <= 20 ? 4 : 3;

    const activeDateKeys = [];
    for (let i = 0; i < spanDays; i++) {
      activeDateKeys.push(formatLocalYmd(addDays(win.winStart, i)));
    }

    const list = [];
    for (let i = 0; i < gridTotalCells; i++) {
      const d = addDays(win.winStart, i);
      const key = formatLocalYmd(d);
      const isFuture = d.getTime() > win.today.getTime();
      const rec = ANTIGRAVITY_TOKEN_DATA.dailyMap[key];
      list.push({ date: d, key, tokens: rec ? rec.total : 0, rec, isFuture, isToday: key === todayKey });
    }

    const sig = `${win.firstStr}:${formatLocalYmd(win.winStart)}:${spanDays}:${Object.keys(ANTIGRAVITY_TOKEN_DATA.dailyMap).length}`;
    if (!forceRebuild && colsBox.children.length > 0 && colsBox.getAttribute('data-sig') === sig) {
      updateSummaryBar(activeDateKeys);
      return;
    }

    colsBox.replaceChildren();
    monthsBox.replaceChildren();
    colsBox.setAttribute('data-sig', sig);
    colsBox.style.gridTemplateColumns = `repeat(${numCols}, minmax(0, 1fr))`;
    colsBox.style.gap = `${gapPx}px`;

    const monthMarkers = [];
    let lastM = -1;
    let lastCol = -10;
    const minColStep = Math.max(1, Math.floor(numCols / 10));

    for (let c = 0; c < numCols; c++) {
      const col = document.createElement('div');
      col.className = 'heat-week-col';
      col.style.gridTemplateRows = `repeat(${rowsPerCol}, minmax(0, 1fr))`;
      col.style.gap = `${gapPx}px`;
      const slice = list.slice(c * rowsPerCol, (c + 1) * rowsPerCol);
      const firstInSlice = slice.find(it => it.date.getDate() === 1) || slice[0];
      const mNum = firstInSlice.date.getMonth() + 1;
      if (mNum !== lastM) {
        if (c === 0 || (c - lastCol >= minColStep && numCols - c >= 1)) {
          monthMarkers.push({ month: mNum, colIdx: c });
          lastCol = c;
        }
        lastM = mNum;
      }

      slice.forEach((item, rIdx) => {
        const cell = document.createElement('div');
        const lvl = getLvl(item.tokens);
        cell.className = `heat-cell lvl-${lvl}${item.isFuture ? ' is-future' : ''}${item.isToday ? ' is-today' : ''}`;
        cell.setAttribute('data-date', item.key);
        cell.setAttribute('data-tokens', String(item.tokens));

        if (numCols <= 22) {
          // 去噪：日期数字只出现在「每月 1 日 / 首次使用日 / 今天」，其余日期悬停查看
          const m = item.date.getMonth() + 1;
          const day = item.date.getDate();
          const isFirstUse = item.key === win.firstStr;
          if (day === 1 || isFirstUse || item.isToday) {
            const lblSpan = document.createElement('span');
            lblSpan.className = 'heat-cell-lbl';
            lblSpan.textContent = item.isToday && !isFirstUse && day !== 1 ? '今天' : `${m}/${day}`;
            cell.appendChild(lblSpan);
          }
        }

        const showPop = () => {
          const d = item.date;
          const costInfo = typeof getDailyReferenceCost === 'function'
            ? getDailyReferenceCost(item.rec, {
                dateKey: item.key,
                pricingMode,
                cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs
              })
            : { costUSD: 0, models: [] };
          const rec = item.rec;
          const cachePct = rec?.total > 0 ? Math.round(((Number(rec.cache) || 0) / rec.total) * 100) : 0;
          fillHeatPop({
            title: `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日${item.isToday ? '（今日）' : (item.key === win.firstStr ? '（首次使用）' : '')}`,
            tokens: item.tokens,
            costUSD: costInfo.costUSD,
            rec,
            note: rec ? `${Number(rec.steps) || 0} 步请求 · 缓存 ${cachePct}%` : '',
            costObj: rec ? costInfo : null,
            emptyText: item.isFuture ? '未来日期（待产生记录）' : '0 Tokens'
          });
          positionHeatPop(cell.getBoundingClientRect());
        };

        cell.addEventListener('mouseenter', showPop);
        cell.addEventListener('mouseleave', hidePopover);
        cell.addEventListener('click', showPop);

        col.appendChild(cell);
      });
      colsBox.appendChild(col);
    }

    monthMarkers.forEach(mm => {
      const lbl = document.createElement('span');
      lbl.className = 'heat-month-item';
      const pctLeft = numCols > 0 ? (mm.colIdx / numCols) * 100 : 0;
      lbl.style.left = `${pctLeft.toFixed(2)}%`;
      lbl.textContent = `${mm.month}月`;
      monthsBox.appendChild(lbl);
    });

    updateSummaryBar(activeDateKeys);
  }

  function renderHeatmapWeekly() {
    const box = el('h-weekly-box');
    if (!box) return;
    box.replaceChildren();

    const scale = getEffectiveHeatmapScale();
    const [cEmpty, c1, c2, c3, c4] = scale;
    const win = computeTimelineWindow();
    const totalWeeks = Math.max(4, Math.min(52, Math.ceil(win.totalDays / 7)));
    const weeksData = [];
    const allWinDates = [];
    let max = 1;

    for (let c = 0; c < totalWeeks; c++) {
      let sum = 0;
      let sDate = null, eDate = null;
      const weekDates = [];
      for (let r = 0; r < 7; r++) {
        const d = addDays(win.winStart, c * 7 + r);
        const k = formatLocalYmd(d);
        weekDates.push(k);
        if (d.getTime() <= win.today.getTime()) allWinDates.push(k);
        if (!sDate) sDate = d;
        eDate = d;
        const rec = ANTIGRAVITY_TOKEN_DATA.dailyMap[k];
        if (rec) sum += rec.total;
      }
      if (sum > max) max = sum;
      weeksData.push({ sum, sDate, eDate, startKey: formatLocalYmd(sDate), weekDates });
    }

    weeksData.forEach(w => {
      const col = document.createElement('div');
      col.className = 'w-bar-col';
      col.setAttribute('data-week-start', w.startKey);
      const track = document.createElement('div');
      track.className = 'w-bar-track';
      const fill = document.createElement('div');
      fill.className = 'w-bar-fill';
      const pct = Math.max(4, (w.sum / max) * 100);
      fill.style.height = `${pct}%`;
      const lvl = typeof getLvlForRange === 'function' ? getLvlForRange(w.sum, 'week', max) : (w.sum === 0 ? 0 : (w.sum < 1e7 ? 1 : (w.sum < 5e7 ? 2 : (w.sum < 1.5e8 ? 3 : 4))));
      fill.style.backgroundColor = w.sum === 0 ? cEmpty : (scale[lvl] || c4);
      track.appendChild(fill);
      col.appendChild(track);
      if (totalWeeks <= 14) {
        const lbl = document.createElement('span');
        lbl.className = 'w-bar-lbl';
        lbl.textContent = `${w.sDate.getMonth() + 1}.${String(w.sDate.getDate()).padStart(2, '0')}`;
        col.appendChild(lbl);
      }

      const showPop = () => {
        const agg = typeof calculateIntervalCost === 'function'
          ? calculateIntervalCost(ANTIGRAVITY_TOKEN_DATA.dailyMap, w.weekDates, {
              todayStr: formatLocalYmd(win.today),
              pricingMode,
              cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs
            })
          : { totalCostUSD: 0, netTokens: 0, cacheRatio: 0, models: [] };
        const recSum = sumDailyRecs(w.weekDates);
        fillHeatPop({
          title: `${w.sDate.getFullYear()}年${w.sDate.getMonth() + 1}月${w.sDate.getDate()}日 – ${w.eDate.getMonth() + 1}月${w.eDate.getDate()}日`,
          tokens: w.sum,
          costUSD: agg.totalCostUSD,
          rec: recSum,
          note: w.sum > 0 ? `周累计 · 活跃 ${recSum.activeDays} 天 · 缓存 ${agg.cacheRatio}%` : '',
          costObj: w.sum > 0 ? agg : null
        });
        positionHeatPop(col.getBoundingClientRect());
      };

      col.addEventListener('mouseenter', showPop);
      col.addEventListener('mouseleave', hidePopover);
      col.addEventListener('click', showPop);

      box.appendChild(col);
    });

    updateSummaryBar(allWinDates);
  }

  function renderHeatmapMonthly() {
    const box = el('h-monthly-box');
    if (!box) return;
    box.replaceChildren();

    const scrollBox = el('h-scroll-box') || box.parentElement;
    const rect = scrollBox && typeof scrollBox.getBoundingClientRect === 'function' ? scrollBox.getBoundingClientRect() : null;
    const W = (rect && rect.width > 200) ? Math.floor(rect.width - 16) : 670;
    const H = 95;

    const scale = getEffectiveHeatmapScale();
    const win = computeTimelineWindow();
    const today = win.today;
    const todayKey = formatLocalYmd(today);

    const targetDate = new Date(today.getFullYear(), today.getMonth() + heatMonthOffset, 1);
    const targetYear = targetDate.getFullYear();
    const targetMonth = targetDate.getMonth();
    const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();

    const gap = 5;
    let bestC = daysInMonth, bestS = 0;
    for (let r = 1; r <= 7; r++) {
      const c = Math.ceil(daysInMonth / r);
      const s = Math.min((W - (c - 1) * gap) / c, (H - (r - 1) * gap) / r);
      if (s > bestS) {
        bestS = s;
        bestC = c;
      }
    }
    bestS = Math.floor(bestS);
    const showDayNum = bestS >= 22;

    const grid = document.createElement('div');
    grid.className = 'heat-month-grid';
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = `repeat(${bestC}, ${bestS}px)`;
    grid.style.gridAutoRows = `${bestS}px`;
    grid.style.gap = `${gap}px`;
    grid.style.justifyContent = 'center';
    grid.style.alignContent = 'center';
    grid.style.height = `${H}px`;

    const dateKeys = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(targetYear, targetMonth, day);
      const k = formatLocalYmd(d);
      dateKeys.push(k);
      const isFuture = d.getTime() > today.getTime();
      const isToday = k === todayKey;
      const rec = ANTIGRAVITY_TOKEN_DATA.dailyMap[k];
      const tokens = rec ? rec.total : 0;
      const lvl = getLvl(tokens);

      const cell = document.createElement('div');
      cell.className = `heat-month-cell heat-cell lvl-${lvl}${isFuture ? ' is-future' : ''}${isToday ? ' is-today' : ''}`;
      cell.style.width = `${bestS}px`;
      cell.style.height = `${bestS}px`;
      cell.style.backgroundColor = scale[lvl];
      cell.setAttribute('data-date', k);
      cell.setAttribute('data-tokens', String(tokens));

      if (showDayNum) {
        const numSpan = document.createElement('span');
        numSpan.className = 'heat-month-cell-num';
        numSpan.textContent = String(day);
        cell.appendChild(numSpan);
      }

      const showPop = () => {
        const costInfo = typeof getDailyReferenceCost === 'function'
          ? getDailyReferenceCost(rec, {
              dateKey: k,
              pricingMode,
              cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs
            })
          : { costUSD: 0, models: [] };
        const cachePct = rec?.total > 0 ? Math.round(((Number(rec.cache) || 0) / rec.total) * 100) : 0;
        fillHeatPop({
          title: `${targetYear}年${targetMonth + 1}月${day}日${isToday ? '（今日）' : ''}`,
          tokens,
          costUSD: costInfo.costUSD,
          rec,
          note: rec ? `${Number(rec.steps) || 0} 步请求 · 缓存 ${cachePct}%` : '',
          costObj: rec ? costInfo : null,
          emptyText: isFuture ? '未来日期（待产生记录）' : '0 Tokens'
        });
        positionHeatPop(cell.getBoundingClientRect());
      };

      cell.addEventListener('mouseenter', showPop);
      cell.addEventListener('mouseleave', hidePopover);
      cell.addEventListener('click', showPop);

      grid.appendChild(cell);
    }

    box.appendChild(grid);
    updateSummaryBar(dateKeys);
  }

  function renderHeatmapYearly() {
    const box = el('h-yearly-box');
    if (!box) return;
    box.replaceChildren();

    const scrollBox = el('h-scroll-box') || box.parentElement;
    const rect = scrollBox && typeof scrollBox.getBoundingClientRect === 'function' ? scrollBox.getBoundingClientRect() : null;
    const W = (rect && rect.width > 200) ? Math.floor(rect.width - 16) : 670;
    const H = 95;

    const scale = getEffectiveHeatmapScale();
    const win = computeTimelineWindow();
    const today = win.today;
    const thisYear = today.getFullYear();
    const thisMonth = today.getMonth();
    const targetYear = thisYear + heatYearOffset;

    const monthsData = [];
    const allYearDates = [];
    let maxMonthTokens = 1;

    for (let m = 0; m < 12; m++) {
      const daysCount = new Date(targetYear, m + 1, 0).getDate();
      let mTokens = 0;
      const mDates = [];
      for (let d = 1; d <= daysCount; d++) {
        const dateObj = new Date(targetYear, m, d);
        const k = formatLocalYmd(dateObj);
        mDates.push(k);
        allYearDates.push(k);
        const rec = ANTIGRAVITY_TOKEN_DATA.dailyMap[k];
        if (rec) mTokens += rec.total;
      }
      const isCurrent = (targetYear === thisYear && m === thisMonth);
      const isFuture = (targetYear > thisYear || (targetYear === thisYear && m > thisMonth));
      if (!isFuture && mTokens > maxMonthTokens) {
        maxMonthTokens = mTokens;
      }
      monthsData.push({
        monthIndex: m,
        monthName: `${m + 1}月`,
        tokens: mTokens,
        dates: mDates,
        isCurrent,
        isFuture
      });
    }

    const createSvgNode = tag => {
      if (typeof document !== 'undefined' && typeof document.createElementNS === 'function') {
        return document.createElementNS('http://www.w3.org/2000/svg', tag);
      }
      return document.createElement(tag);
    };

    const svg = createSvgNode('svg');
    svg.setAttribute('class', 'heat-yearly-svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('width', String(W));
    svg.setAttribute('height', String(H));

    const Rmin = 6;
    const Rmax = 24;
    const colW = W / 12;
    const cy = 42;

    let peakMonthIndex = -1;
    let peakTokens = 0;
    monthsData.forEach(item => {
      if (!item.isFuture && item.tokens > peakTokens) {
        peakTokens = item.tokens;
        peakMonthIndex = item.monthIndex;
      }
    });

    monthsData.forEach((item, idx) => {
      const cx = colW * idx + colW / 2;
      const g = createSvgNode('g');
      g.setAttribute('class', 'heat-yearly-bubble-group');
      g.style.animationDelay = `${idx * 18}ms`;

      let radius = Rmin;
      if (!item.isFuture && item.tokens > 0) {
        const ratio = Math.sqrt(item.tokens / maxMonthTokens);
        radius = Rmin + ratio * (Rmax - Rmin);
      }

      const lvl = item.isFuture ? 0 : (typeof getLvlForRange === 'function' ? getLvlForRange(item.tokens, 'month', maxMonthTokens) : getLvl(item.tokens));
      const fillCol = item.isFuture ? 'transparent' : (scale[lvl] || scale[0]);

      const circle = createSvgNode('circle');
      circle.setAttribute('class', 'bubble-main');
      circle.setAttribute('cx', String(cx));
      circle.setAttribute('cy', String(cy));
      circle.setAttribute('r', String(radius));
      circle.setAttribute('fill', fillCol);
      // 主题感知描边：浅色模式下未来月份虚线圈不再白底隐形
      circle.setAttribute('stroke', item.isFuture ? 'var(--ag-hairline-strong)' : (item.monthIndex === peakMonthIndex ? 'var(--ag-text-primary)' : 'var(--ag-hairline)'));
      circle.setAttribute('stroke-width', item.monthIndex === peakMonthIndex ? '1.6' : '1');
      if (item.isFuture) {
        circle.setAttribute('stroke-dasharray', '2,2');
      }
      g.appendChild(circle);

      if (item.isCurrent) {
        const activeRing = createSvgNode('circle');
        activeRing.setAttribute('cx', String(cx));
        activeRing.setAttribute('cy', String(cy));
        activeRing.setAttribute('r', String(radius + 4));
        activeRing.setAttribute('fill', 'none');
        activeRing.setAttribute('stroke', 'var(--ag-accent)');
        activeRing.setAttribute('stroke-width', '1.5');
        activeRing.setAttribute('stroke-dasharray', '3,3');
        g.appendChild(activeRing);
      }

      if (item.monthIndex === peakMonthIndex && item.tokens > 0) {
        const peakBadge = createSvgNode('text');
        peakBadge.setAttribute('x', String(cx));
        peakBadge.setAttribute('y', String(cy - radius - 5));
        peakBadge.setAttribute('text-anchor', 'middle');
        peakBadge.setAttribute('font-size', '10');
        peakBadge.setAttribute('font-weight', '600');
        peakBadge.setAttribute('fill', 'var(--ag-accent)');
        peakBadge.textContent = '峰值';
        g.appendChild(peakBadge);
      }

      const text = createSvgNode('text');
      text.setAttribute('x', String(cx));
      text.setAttribute('y', String(H - 12));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('font-size', '10');
      text.setAttribute('fill', item.isCurrent ? 'var(--ag-text-primary)' : 'var(--ag-text-muted)');
      text.setAttribute('font-weight', item.isCurrent ? '600' : '400');
      text.textContent = item.monthName;
      g.appendChild(text);

      const showPop = () => {
        const agg = typeof calculateIntervalCost === 'function'
          ? calculateIntervalCost(ANTIGRAVITY_TOKEN_DATA.dailyMap, item.dates, {
              todayStr: formatLocalYmd(win.today),
              pricingMode,
              cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs
            })
          : { totalCostUSD: 0, netTokens: 0, cacheRatio: 0, activeDays: 0, models: [] };
        const recSum = sumDailyRecs(item.dates);
        fillHeatPop({
          title: `${targetYear}年${item.monthName}${item.isCurrent ? '（进行中）' : (item.monthIndex === peakMonthIndex ? '（年度峰值）' : '')}`,
          tokens: item.tokens,
          costUSD: agg.totalCostUSD,
          rec: recSum,
          note: item.tokens > 0 ? `月度合计 · 活跃 ${recSum.activeDays} 天 · 缓存 ${agg.cacheRatio}%` : '',
          costObj: item.tokens > 0 ? agg : null,
          emptyText: item.isFuture ? '未来月份（尚未产生用量）' : '0 Tokens'
        });
        const r = g.getBoundingClientRect ? g.getBoundingClientRect() : { left: cx, top: cy, width: radius * 2, height: radius * 2 };
        positionHeatPop(r);
      };

      g.addEventListener('mouseenter', showPop);
      g.addEventListener('mouseleave', hidePopover);
      g.addEventListener('click', showPop);

      svg.appendChild(g);
    });

    box.appendChild(svg);
    updateSummaryBar(allYearDates);
  }

  function renderHeatmapCum() {
    const cvs = el('h-cum-canvas');
    if (!cvs || !cvs.getContext) return;
    const ctx = cvs.getContext('2d');
    const rect = cvs.getBoundingClientRect ? cvs.getBoundingClientRect() : { width: 670 };
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    const width = (rect.width || 670);
    const height = 100;
    cvs.width = width * dpr;
    cvs.height = height * dpr;
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, width, height);

    const win = computeTimelineWindow();
    const map = ANTIGRAVITY_TOKEN_DATA.dailyMap || {};
    const winStartKey = formatLocalYmd(win.winStart);
    // 计算窗口起点之前的历史滚存基数（支持跨年翻页时累计曲线连续）
    let running = 0;
    for (const [k, rec] of Object.entries(map)) {
      if (k < winStartKey && rec?.total > 0) running += rec.total;
    }

    const activeEnd = win.winEnd.getTime() > win.today.getTime() ? win.today : win.winEnd;
    const plotDays = Math.max(1, Math.floor((activeEnd.getTime() - win.winStart.getTime()) / 86400000) + 1);
    const points = [];

    for (let i = 0; i < plotDays; i++) {
      const d = addDays(win.winStart, i);
      const k = formatLocalYmd(d);
      const rec = map[k];
      if (rec) running += rec.total;
      points.push({ date: d, key: k, val: running });
    }

    const max = running || 1;
    const denom = Math.max(1, points.length - 1);
    const step = points.length === 1 ? width : (width / denom);

    const scale = getEffectiveHeatmapScale();
    const strokeColor = customColors.tokenAccent || scale[4];
    const strokeRgb = hexToRgb(normalizeHex(strokeColor)) || { r: 217, g: 119, b: 87 };
    let inkMuted = 'rgba(128,128,128,0.6)';
    let inkLine = 'rgba(128,128,128,0.35)';
    let inkSurface = '#ffffff';
    try {
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        const hcs = window.getComputedStyle(host);
        inkMuted = hcs.getPropertyValue('--ag-text-muted').trim() || inkMuted;
        inkLine = hcs.getPropertyValue('--ag-hairline-strong').trim() || inkLine;
        inkSurface = hcs.getPropertyValue('--ag-surface').trim() || inkSurface;
      }
    } catch {}
    const yOf = v => height - (v / max) * (height - 12);
    const xOf = idx => (points.length === 1 ? width / 2 : idx * step);

    // 累计曲线绘制（悬停时叠加竖向细线 + 曲线圆点）
    const drawCum = (hoverIdx = -1) => {
      try { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); } catch {}
      ctx.clearRect(0, 0, width, height);
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, `rgba(${strokeRgb.r}, ${strokeRgb.g}, ${strokeRgb.b}, 0.30)`);
      grad.addColorStop(1, `rgba(${strokeRgb.r}, ${strokeRgb.g}, ${strokeRgb.b}, 0.02)`);

      ctx.beginPath();
      ctx.moveTo(0, height);
      points.forEach((pt, idx) => ctx.lineTo(xOf(idx), yOf(pt.val)));
      if (points.length === 1) ctx.lineTo(width, yOf(points[0].val));
      ctx.lineTo(width, height);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      points.forEach((pt, idx) => {
        const x = points.length === 1 ? 0 : idx * step;
        if (idx === 0) ctx.moveTo(x, yOf(pt.val));
        else ctx.lineTo(x, yOf(pt.val));
      });
      if (points.length === 1) ctx.lineTo(width, yOf(points[0].val));
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2;
      ctx.stroke();

      if (hoverIdx >= 0 && points[hoverIdx]) {
        const hx = Math.round(xOf(hoverIdx)) + 0.5;
        const hy = yOf(points[hoverIdx].val);
        ctx.beginPath();
        ctx.moveTo(hx, 0);
        ctx.lineTo(hx, height);
        ctx.strokeStyle = inkLine;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(hx, hy, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = strokeColor;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = inkSurface;
        ctx.stroke();
      }

      // 首末日期刻度（中性小字，不抢主曲线）
      try {
        ctx.font = `10.5px ${getComputedStyle(host).fontFamily || 'sans-serif'}`;
      } catch {
        ctx.font = '10.5px sans-serif';
      }
      ctx.fillStyle = inkMuted;
      ctx.textBaseline = 'bottom';
      if (points.length > 1) {
        const f = points[0].date;
        const l = points[points.length - 1].date;
        ctx.textAlign = 'left';
        ctx.fillText(`${f.getMonth() + 1}/${f.getDate()}`, 2, height - 2);
        ctx.textAlign = 'right';
        ctx.fillText(`${l.getMonth() + 1}/${l.getDate()}`, width - 2, height - 2);
      }
    };
    drawCum(-1);

    cvs.onmousemove = e => {
      const r = cvs.getBoundingClientRect();
      const mouseX = e.clientX - r.left;
      const idx = points.length === 1 ? 0 : Math.min(points.length - 1, Math.max(0, Math.round(mouseX / step)));
      const pt = points[idx];
      drawCum(idx);
      const cumDates = Object.keys(map).filter(k => k <= pt.key);
      const agg = typeof calculateIntervalCost === 'function'
        ? calculateIntervalCost(map, cumDates, {
            todayStr: formatLocalYmd(win.today),
            pricingMode,
            cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs
          })
        : { totalCostUSD: 0, models: [] };
      fillHeatPop({
        title: `${pt.date.getFullYear()}年${pt.date.getMonth() + 1}月${pt.date.getDate()}日 · 累计总量`,
        tokens: pt.val,
        costUSD: agg.totalCostUSD,
        rec: sumDailyRecs(cumDates),
        note: `自首次使用日（${formatZhYmd(win.firstStr)}）起累计`,
        costObj: pt.val > 0 ? agg : null
      });
      const px = r.left + xOf(idx);
      const py = r.top + yOf(pt.val);
      positionHeatPop({ left: px - 1, top: py - 4, width: 2, height: 8, bottom: py + 4 });
    };
    cvs.onmouseleave = () => {
      hidePopover();
      drawCum(-1);
    };

    const allWinDates = [];
    for (let i = 0; i < win.totalDays; i++) allWinDates.push(formatLocalYmd(addDays(win.winStart, i)));
    updateSummaryBar(allWinDates);
  }

  // 初始化首次使用日与时间轴显示并触发后台完整历史同步
  applyTokenHistoryPayload(ANTIGRAVITY_TOKEN_DATA);
  void syncTokenHistoryFromHost();

  function getEffectiveLatest() {
    if (!state.latest) return null;
    if (typeof applyPostCompactionContext === 'function' && state.scan?.session) {
      return applyPostCompactionContext(state.latest, state.scan.session);
    }
    return state.latest;
  }

  function updateRingAndBubble(d, session, pct, danger, stale, incomplete) {
    const ringFill = el('ring-fill');
    // 气泡文案先写入本地缓冲，再交给共享气泡（仅当前锚点为上下文胶囊时才落到 DOM）
    const tipTitle = { textContent: '' };
    const tipPct = { textContent: '' };
    const tipDetail = { textContent: '' };

    // 区分常态颜色与高占用着色状态
    let occupancy = 'normal';
    if (danger || (pct != null && pct >= 90)) {
      occupancy = 'danger';
    } else if ((pct != null && pct >= 75) || stale) {
      occupancy = 'warn';
    }
    host.setAttribute('data-occupancy', occupancy);

    // 1. 圆环进度与未知容量状态表达（未知容量绝不画成 0% 或 100%）
    if (ringFill) {
      if (d?.exceeded) {
        ringFill.setAttribute('data-ring-state', 'exceeded');
        ringFill.setAttribute('stroke-dasharray', `${RING_CIRCUMFERENCE.toFixed(2)} ${RING_CIRCUMFERENCE.toFixed(2)}`);
        ringFill.style.opacity = '1';
      } else if (pct != null) {
        ringFill.setAttribute('data-ring-state', 'determinate');
        if (pct <= 0) {
          ringFill.setAttribute('stroke-dasharray', `0 ${RING_CIRCUMFERENCE.toFixed(2)}`);
          ringFill.style.opacity = '0';
        } else {
          const arcLen = Math.max(1.8, (Math.min(100, pct) / 100) * RING_CIRCUMFERENCE);
          ringFill.setAttribute('stroke-dasharray', `${arcLen.toFixed(2)} ${RING_CIRCUMFERENCE.toFixed(2)}`);
          ringFill.style.opacity = '1';
        }
      } else {
        // 容量未知 / 仅估算 / 尚未就绪：使用均匀虚线环段表示非确定比例，不画成 0% 空环或 100% 满环
        ringFill.setAttribute('data-ring-state', d?.estimated ? 'estimated' : 'unknown');
        ringFill.setAttribute('stroke-dasharray', '3.2 4.97');
        ringFill.style.opacity = '0.55';
      }
    }

    // 2. 悬停信息气泡三层文案（标题 — 使用比例 — 用量与容量）
    if (!tipTitle || !tipPct || !tipDetail) return;

    if (d?.exceeded) {
      tipTitle.textContent = '上下文窗口 · 已超限';
      tipPct.textContent = '100% 已用';
      tipDetail.textContent = d.serviceLimit
        ? `服务端上限 ${fmtBubbleToken(d.serviceLimit)} token`
        : '服务端已拒绝本轮输入';
    } else if (d?.error) {
      const ec = d.errorClassification;
      tipTitle.textContent = `上下文窗口 · ${ec?.shortBadge || '请求异常'}`;
      tipPct.textContent = ec?.headline || '最近请求失败';
      tipDetail.textContent = d?.actual != null && d?.budget
        ? `保留上次上下文 ${fmtBubbleToken(d.actual)} / ${fmtBubbleToken(d.budget)} token`
        : (d?.budget
          ? `预算上限 ${fmtBubbleToken(d.budget)} token`
          : '暂无有效的新用量统计');
    } else if (stale && d?.actual != null && d?.budget) {
      const usedRound = Math.min(100, Math.max(0, Math.round((d.actual / d.budget) * 100)));
      const remRound = Math.max(0, 100 - usedRound);
      tipTitle.textContent = '上下文窗口 · 统计延迟';
      tipPct.textContent = `${usedRound}% 已用（剩余 ${remRound}%）`;
      tipDetail.textContent = `已用 ${fmtBubbleToken(d.actual)} token，共 ${fmtBubbleToken(d.budget)}`;
    } else if (stale) {
      tipTitle.textContent = '上下文窗口 · 统计延迟';
      tipPct.textContent = '剩余未知';
      tipDetail.textContent = session
        ? `会话估算 ≈ ${fmtBubbleToken(session.total.low)}–${fmtBubbleToken(session.total.high)} token`
        : '正在等待后台更新统计数据';
    } else if (d?.compactedSinceLastCall && d?.actual != null && d?.budget) {
      const rawPct = pct != null ? pct : (d.actual / d.budget) * 100;
      const usedRound = rawPct > 0 && rawPct < 1 ? 1 : Math.min(100, Math.max(0, Math.round(rawPct)));
      const remRound = Math.max(0, 100 - usedRound);
      tipTitle.textContent = '上下文窗口 · 已压缩';
      tipPct.textContent = `约 ${usedRound}% 已用（剩余 ${remRound}%）`;
      tipDetail.textContent = `压缩后约 ${fmtBubbleToken(d.actual)} token，共 ${fmtBubbleToken(d.budget)} · 下轮更新实测`;
    } else if (d?.compactedSinceLastCall && d?.actual != null && !d?.budget) {
      tipTitle.textContent = '上下文窗口 · 已压缩';
      tipPct.textContent = '容量未知';
      tipDetail.textContent = `压缩后约 ${fmtBubbleToken(d.actual)} token · 下轮更新实测`;
    } else if (d?.actual != null && d?.budget) {
      const rawPct = pct != null ? pct : (d.actual / d.budget) * 100;
      const usedRound = rawPct > 0 && rawPct < 1 ? 1 : Math.min(100, Math.max(0, Math.round(rawPct)));
      const remRound = Math.max(0, 100 - usedRound);
      tipTitle.textContent = '上下文窗口';
      tipPct.textContent = `${usedRound}% 已用（剩余 ${remRound}%）`;
      tipDetail.textContent = `已用 ${fmtBubbleToken(d.actual)} token，共 ${fmtBubbleToken(d.budget)}${incomplete ? '（含未知附件）' : ''}`;
    } else if (d?.actual != null && !d?.budget) {
      tipTitle.textContent = '上下文窗口';
      tipPct.textContent = '容量未知';
      tipDetail.textContent = `已用 ${fmtBubbleToken(d.actual)} token，总容量未知`;
    } else if (d?.estimated || d?.estimate != null) {
      tipTitle.textContent = '上下文窗口 · 本地估算';
      tipPct.textContent = '真实占比未知';
      tipDetail.textContent = `已用 ≈ ${fmtBubbleToken(d.estimate)} token${d.budget ? `，共 ${fmtBubbleToken(d.budget)}` : '，总容量未知'}`;
    } else if (session) {
      tipTitle.textContent = '上下文窗口 · 本地估算';
      tipPct.textContent = '等待请求统计';
      tipDetail.textContent = `会话累计 ≈ ${fmtBubbleToken(session.total.low)}–${fmtBubbleToken(session.total.high)} token`;
    } else {
      tipTitle.textContent = '上下文窗口';
      tipPct.textContent = '读取中…';
      tipDetail.textContent = '';
    }

    setTooltipContent('context', { title: tipTitle.textContent, pct: tipPct.textContent, detail: tipDetail.textContent });
  }

  function syncContextBadgeText() {
    const ctxAmount = el('context-amount');
    if (!ctxAmount) return;
    const d = getEffectiveLatest();
    const session = state.scan?.session;
    const danger = d?.exceeded || d?.error;
    const isMinimal = state.layoutMode === 'minimal';

    let pct = null;
    if (d?.exceeded) {
      pct = 100;
    } else if (d?.percent != null && !danger) {
      pct = Math.min(100, Math.max(0, d.percent));
    } else if (d?.actual != null && d?.budget && !danger) {
      pct = Math.min(100, Math.max(0, (d.actual / d.budget) * 100));
    }

    if (d?.exceeded) {
      ctxAmount.textContent = isMinimal ? '100%' : '超限 (100%)';
    } else if (d?.error) {
      const shortErr = d.errorClassification?.shortBadge || '异常';
      if (d?.actual != null && !isMinimal) {
        ctxAmount.textContent = `${short(d.actual)} (${shortErr})`;
      } else {
        ctxAmount.textContent = shortErr;
      }
    } else if (d?.actual != null) {
      const pctRound = pct != null ? (pct > 0 && pct < 1 ? 1 : Math.round(pct)) : null;
      const prefix = d.compactedSinceLastCall ? '~' : '';
      if (isMinimal) {
        ctxAmount.textContent = pctRound != null ? `${prefix}${pctRound}%` : `${prefix}${short(d.actual)}`;
      } else {
        ctxAmount.textContent = pctRound != null ? `${prefix}${short(d.actual)} (${pctRound}%)` : `${prefix}${short(d.actual)}`;
      }
    } else if (d?.estimate != null) {
      ctxAmount.textContent = `≈${short(d.estimate)}`;
    } else if (session?.total?.high > 0) {
      const mid = Math.round(((session.total.low || 0) + (session.total.high || 0)) / 2);
      ctxAmount.textContent = `≈${short(mid)}`;
    } else if (state.requestBusy || state.scanBusy) {
      ctxAmount.textContent = '…';
    } else {
      ctxAmount.textContent = '--';
    }
  }

  function syncSpeedBadgeText() {
    const sp = state.latest?.speed;
    const speedAmount = el('speed-amount');
    const overflowSpeedVal = el('overflow-speed-val');
    if (!speedAmount) return;
    const isCompact = state.layoutMode === 'compact';
    if (sp?.tps != null) {
      speedAmount.textContent = isCompact ? `${sp.tps}` : `${sp.tps} tok/s`;
      if (overflowSpeedVal) overflowSpeedVal.textContent = `${sp.tps} tok/s`;
    } else if (state.requestBusy) {
      speedAmount.textContent = isCompact ? '…' : '计算中…';
      if (overflowSpeedVal) overflowSpeedVal.textContent = '计算中…';
    } else {
      speedAmount.textContent = isCompact ? '--' : '-- tok/s';
      if (overflowSpeedVal) overflowSpeedVal.textContent = '-- tok/s';
    }
  }

  // 渲染上下文与全局状态
  function render() {
    host.hidden = !state.route;
    if (!state.route) {
      hideContextTooltip();
      return;
    }
    ensureHostDocked();

    const d = getEffectiveLatest(), session = state.scan?.session;
    const stale = state.requestError || state.requestAt && Date.now() - state.requestAt > 20000;
    const incomplete = session?.unknownFiles > 0;
    const danger = d?.exceeded || d?.error;

    let pct = null;
    if (d?.exceeded) {
      pct = 100;
    } else if (d?.percent != null && !danger && !stale) {
      pct = Math.min(100, Math.max(0, d.percent));
    } else if (d?.actual != null && d?.budget && !danger && !stale) {
      pct = Math.min(100, Math.max(0, (d.actual / d.budget) * 100));
    }

    const barFill = el('bar-fill');
    if (barFill) barFill.style.width = pct != null ? `${pct}%` : (d?.exceeded ? '100%' : '0%');

    updateRingAndBubble(d, session, pct, danger, stale, incomplete);

    const status = d?.exceeded
      ? '服务端已拒绝：输入超限。本地估算不可靠，不能据此判断剩余空间。'
      : d?.error
        ? (d.errorClassification?.detail ? `${d.errorClassification.headline}：${d.errorClassification.detail}` : '最近请求失败。没有有效的新用量统计，请查看原始错误。')
        : stale
          ? '最近请求统计读取异常或延迟，不能判断剩余空间。'
          : state.scanError
            ? '全会话扫描未完成：' + state.scanError
            : incomplete
              ? `存在 ${session.unknownFiles} 个附件含未知内容；会话总量仍未计全，不能据此保证不会超限。`
              : d?.compactedSinceLastCall
                ? '已完成上下文压缩；当前为压缩后估算占用，下轮回复后更新为服务端实测值。'
              : d?.estimated
                ? '只有客户端估算，附件等内容可能未计全；当前请求真实占用未知。'
                : '请求用量与会话累计分别统计；会话 token 数始终为本地估算。';
    el('status').textContent = status;
    // 状态左侧细线语义：告警 / 提示 / 常态（中性），替代旧版蓝紫色 tone
    el('status').setAttribute?.('data-tone', danger ? 'danger' : (stale || incomplete || state.scanError || d?.estimated) ? 'warn' : 'info');

    const corpus = session ? `会话${range(session.total)}${incomplete ? '＋未知' : ''}` : state.scanBusy ? '会话扫描中…' : '会话待扫描';

    if (d?.exceeded) {
      el('amount').textContent = '服务端超限';
      setHoverExtra(' · 100% 已溢出');
    } else if (d?.error) {
      el('amount').textContent = d.errorClassification?.shortBadge || '请求失败';
      setHoverExtra('');
    } else if (stale) {
      el('amount').textContent = '统计延迟';
      setHoverExtra(` · ${corpus}`);
    } else if (d?.actual != null) {
      const pctStr = pct != null ? ` (${pct.toFixed(0)}%)` : '';
      const prefix = d.compactedSinceLastCall ? '~' : '';
      el('amount').textContent = `${prefix}${short(d.actual)}${pctStr}`;
      const budgetStr = d?.budget ? ` / ${short(d.budget)}` : '';
      setHoverExtra(`${budgetStr} · ${corpus}`);
    } else {
      el('amount').textContent = '真实量未知';
      setHoverExtra(` · ${corpus}`);
    }

    syncContextBadgeText();

    // 渲染输出速度 (统一使用 tok/s；悬停详情走共享气泡，不再使用系统原生 title)
    const sp = d?.speed;
    const speedHoverExtra = el('speed-hover-extra');
    syncSpeedBadgeText();
    if (sp?.tps != null) {
      if (speedHoverExtra) {
        speedHoverExtra.textContent = `${sp.duration ? ` · ${sp.duration}s` : ''}${sp.outputTokens ? ` · ${short(sp.outputTokens)} tok` : ''}`;
      }
      const detailParts = [];
      if (sp.duration != null) detailParts.push(`总耗时 ${sp.duration}s`);
      if (sp.ttft != null) detailParts.push(`首字 ${sp.ttft}s`);
      detailParts.push(`产出 ${fmt(sp.outputTokens)} tok`);
      setTooltipContent('speed', {
        title: '输出速度',
        pct: `${sp.tps} tok/s${sp.streamingTps ? `（流式 ${sp.streamingTps} tok/s）` : ''}`,
        detail: detailParts.join(' · ')
      });
    } else if (state.requestBusy) {
      if (speedHoverExtra) speedHoverExtra.textContent = '';
      setTooltipContent('speed', { title: '输出速度', pct: '计算中…', detail: '' });
    } else {
      if (speedHoverExtra) speedHoverExtra.textContent = ' · 待生成';
      setTooltipContent('speed', { title: '输出速度', pct: '等待模型输出', detail: '' });
    }

    renderQuotaCapsuleAndPanel(false);

    if (el('key-summary')) {
      const keyBar = el('key-bar-fill');
      const keyBadge = el('key-badge');
      const keyUsed = el('key-used');
      const keyLimit = el('key-limit');
      const keyRemaining = el('key-remaining');
      const keyTakeaway = el('key-takeaway');

      if (keyBar) keyBar.style.width = pct != null ? `${pct}%` : (d?.exceeded ? '100%' : '0%');

      if (d?.exceeded) {
        if (keyBadge) { keyBadge.textContent = '已超限'; keyBadge.className = 'key-pill pill-danger'; }
        if (keyUsed) keyUsed.textContent = d.serviceLimit ? `>${short(d.serviceLimit)}` : '超限';
        if (keyLimit) keyLimit.textContent = d.serviceLimit ? short(d.serviceLimit) : (d.budget ? short(d.budget) : '—');
        if (keyRemaining) keyRemaining.textContent = '0';
      } else if (d?.error) {
        const ec = d.errorClassification;
        if (keyBadge) { keyBadge.textContent = ec?.shortBadge || '异常'; keyBadge.className = 'key-pill pill-danger'; }
        if (keyUsed) keyUsed.textContent = d?.actual != null ? `${short(d.actual)}${d?.budget ? ` (${((d.actual / d.budget) * 100).toFixed(1)}%)` : ''}` : '—';
        if (keyLimit) keyLimit.textContent = d?.budget ? short(d.budget) : '—';
        if (keyRemaining) keyRemaining.textContent = (d?.actual != null && d?.budget) ? short(Math.max(0, d.budget - d.actual)) : '—';
      } else if (d?.actual != null && pct != null) {
        // 预算上限完全来自服务端动态返回（Gemini 256K / Claude Opus 840K 等），不再臆造 256000 或 1M
        const limitVal = Number(d.budget) || 0;
        const remainVal = limitVal ? Math.max(0, limitVal - d.actual) : 0;

        if (keyBadge) {
          if (d.compactedSinceLastCall) { keyBadge.textContent = '已压缩'; keyBadge.className = 'key-pill pill-muted'; }
          else if (pct >= 90) { keyBadge.textContent = '接近上限'; keyBadge.className = 'key-pill pill-danger'; }
          else if (pct >= 75) { keyBadge.textContent = '偏高'; keyBadge.className = 'key-pill pill-warn'; }
          else { keyBadge.textContent = '正常'; keyBadge.className = 'key-pill pill-muted'; }
        }
        if (keyUsed) keyUsed.textContent = `${d.compactedSinceLastCall ? '约 ' : ''}${short(d.actual)} (${pct.toFixed(1)}%)`;
        if (keyLimit) keyLimit.textContent = limitVal ? short(limitVal) : '—';
        if (keyRemaining) keyRemaining.textContent = limitVal ? `${d.compactedSinceLastCall ? '约 ' : ''}${short(remainVal)}` : '—';
      } else if (d?.compactedSinceLastCall && d?.actual != null) {
        if (keyBadge) { keyBadge.textContent = '已压缩'; keyBadge.className = 'key-pill pill-muted'; }
        if (keyUsed) keyUsed.textContent = `约 ${short(d.actual)}`;
        if (keyLimit) keyLimit.textContent = d?.budget ? short(d.budget) : '—';
        if (keyRemaining) keyRemaining.textContent = '—';
      } else {
        if (keyBadge) { keyBadge.textContent = d?.estimated ? '估算' : '读取中'; keyBadge.className = 'key-pill pill-muted'; }
        if (keyUsed) keyUsed.textContent = d?.estimate ? `约 ${short(d.estimate)}` : (session ? short(session.total.low) : '—');
        if (keyLimit) keyLimit.textContent = d?.budget ? short(d.budget) : '—';
        if (keyRemaining) keyRemaining.textContent = '—';
      }

      if (keyTakeaway) {
        const ec = d?.errorClassification;
        const alert = d?.exceeded
          ? `已超出服务端最大限制${d.serviceLimit ? `（${fmt(d.serviceLimit)} tokens）` : ''}，本轮请求已被拒绝。`
          : d?.error ? (ec?.detail ? `${ec.headline}：${ec.detail}` : '最近请求失败，暂无有效的新统计。') : '';
        keyTakeaway.textContent = alert;
        keyTakeaway.setAttribute('data-quiet', alert ? 'false' : 'true');
      }

      // 最近请求缓存命中率
      const ctxCacheHit = el('ctx-cache-hit');
      if (ctxCacheHit) {
        if (d?.input > 0 && !danger) {
          const hitPct = Math.min(100, Math.round(((d.cached || 0) / d.input) * 100));
          ctxCacheHit.textContent = `缓存命中 ${hitPct}%`;
        } else {
          ctxCacheHit.textContent = '缓存命中 —';
        }
      }

      // /compact 压缩次数（0 次时完全静默）
      const compactNote = el('ctx-compact-note');
      const compactions = Number(session?.compactionCount) || 0;
      if (compactNote) {
        if (compactions > 0) {
          const exactFreed = Number(session?.lastCompactionFreedTokens) || 0;
          const estFreed = exactFreed > 0 ? 0 : (Number(d?.compactionFreedTokens) || 0);
          const freed = exactFreed || estFreed;
          const freedPrefix = estFreed > 0 ? '~' : '';
          compactNote.textContent = `已压缩 ${compactions} 次${freed > 0 ? ` · 释放 ${freedPrefix}${short(freed)}` : ''}`;
          compactNote.title = `本会话已通过 /compact（检查点）压缩 ${compactions} 次${freed > 0 ? `，最近一次释放约 ${fmt(freed)} tokens` : ''}。构成比例仅统计压缩后仍在上下文中的内容；完整归档见「会话构成与诊断明细」。`;
          compactNote.hidden = false;
        } else {
          compactNote.textContent = '';
          compactNote.hidden = true;
        }
      }

      // 活动上下文构成微条：优先服务端实测 tokenBreakdown → 压缩点之后的本地估算 → 全量归档估算（兼容旧数据）
      const bdText = el('ctx-breakdown-text');
      const segIds = ['bd-seg-tools', 'bd-seg-system', 'bd-seg-user', 'bd-seg-assistant', 'bd-seg-thinking', 'bd-seg-attachments'];
      const midVal = g => g ? Math.round(((Number(g.low) || 0) + (Number(g.high) || 0)) / 2) : 0;
      const nb = d?.tokenBreakdown;
      const ab = session?.activeBreakdown;
      const nbTotal = nb ? (Number(nb.system) || 0) + (Number(nb.tools) || 0) + (Number(nb.messages) || 0) : 0;
      const abTotal = ab ? ['systemTokens', 'toolDefTokens', 'userTokens', 'assistantTokens', 'toolResultTokens', 'thinkingTokens'].reduce((s, k) => s + (Number(ab[k]) || 0), 0) : 0;
      let segments = null;
      let bdSource = '';
      if (nb && nbTotal > 0) {
        segments = [
          { id: 'bd-seg-system', label: '系统指令', v: Number(nb.system) || 0 },
          { id: 'bd-seg-tools', label: '工具定义', v: Number(nb.tools) || 0 },
          { id: 'bd-seg-assistant', label: '对话', v: Number(nb.messages) || 0 }
        ];
        bdSource = nb.source === 'compacted'
          ? '压缩后的当前活动上下文构成（基于系统指令与压缩摘要估算，下轮回复后更新实测）'
          : '服务端实测的当前活动上下文构成';
      } else if (ab && abTotal > 0) {
        segments = [
          { id: 'bd-seg-tools', label: '工具', v: Number(ab.toolResultTokens) || 0 },
          { id: 'bd-seg-system', label: '系统', v: (Number(ab.systemTokens) || 0) + (Number(ab.toolDefTokens) || 0) },
          { id: 'bd-seg-user', label: '用户', v: Number(ab.userTokens) || 0 },
          { id: 'bd-seg-assistant', label: '回复', v: Number(ab.assistantTokens) || 0 },
          { id: 'bd-seg-thinking', label: '思考', v: Number(ab.thinkingTokens) || 0 }
        ];
        bdSource = '最近一次压缩之后的活动上下文构成（本地估算）';
      } else if (session && session.groups) {
        segments = [
          { id: 'bd-seg-tools', label: '工具', v: midVal(session.groups.tools) },
          { id: 'bd-seg-system', label: '系统', v: midVal(session.groups.system) + midVal(session.groups.definitions) },
          { id: 'bd-seg-user', label: '用户', v: midVal(session.groups.user) },
          { id: 'bd-seg-assistant', label: '回复', v: midVal(session.groups.assistant) + midVal(session.groups.summaries) },
          { id: 'bd-seg-thinking', label: '思考', v: midVal(session.groups.thinking) },
          { id: 'bd-seg-attachments', label: '附件', v: midVal(session.attachmentTotal) }
        ];
        bdSource = '会话归档构成（本地估算）';
      }
      const resetSegs = () => {
        for (const sid of segIds) {
          const segEl = el(sid);
          if (segEl) {
            segEl.style.width = '0%';
            segEl.setAttribute?.('data-rank', '');
          }
        }
      };
      if (segments) {
        const vTotal = segments.reduce((s, x) => s + x.v, 0);
        if (vTotal > 0) {
          resetSegs();
          const ranked = segments.filter(s => s.v > 0).sort((a, b) => b.v - a.v);
          for (const s of segments) {
            const segEl = el(s.id);
            if (!segEl) continue;
            segEl.style.width = `${((s.v / vTotal) * 100).toFixed(1)}%`;
            const rank = ranked.indexOf(s);
            segEl.setAttribute?.('data-rank', rank >= 0 ? String(rank) : '');
            segEl.title = `${s.label} ${Math.max(1, Math.round((s.v / vTotal) * 100))}%`;
          }
          const topParts = ranked
            .slice(0, 4)
            .map(s => `${s.label} ${Math.max(1, Math.round((s.v / vTotal) * 100))}%`);
          if (bdText) {
            bdText.textContent = `构成：${topParts.join(' · ')}`;
            bdText.title = bdSource;
          }
        } else {
          resetSegs();
          if (bdText) bdText.textContent = '构成：—';
        }
      } else {
        resetSegs();
        if (bdText) {
          bdText.textContent = state.scanBusy ? '构成：扫描中…' : (state.scanError ? '构成：未就绪' : '构成：待扫描');
        }
      }
    }

    if (el('speed-summary')) {
      const spBadge = el('speed-badge');
      const spVal = el('speed-val');
      const spDur = el('speed-duration');
      const spTtft = el('speed-ttft');
      const spTokens = el('speed-tokens');

      if (sp?.tps != null) {
        if (spBadge) {
          // 安静默认：健康速度只给中性标签，仅「偏慢」才着色提醒
          if (sp.tps >= 80) { spBadge.textContent = '极速'; spBadge.className = 'key-pill pill-muted'; }
          else if (sp.tps >= 35) { spBadge.textContent = '流畅'; spBadge.className = 'key-pill pill-muted'; }
          else if (sp.tps >= 15) { spBadge.textContent = '良好'; spBadge.className = 'key-pill pill-muted'; }
          else { spBadge.textContent = '偏慢'; spBadge.className = 'key-pill pill-warn'; }
        }
        if (spVal) spVal.textContent = `${sp.tps} tok/s`;
        if (spDur) spDur.textContent = sp.duration ? `${sp.duration}s` : '—';
        if (spTtft) spTtft.textContent = sp.ttft ? `${sp.ttft}s` : '—';
        if (spTokens) spTokens.textContent = `${fmt(sp.outputTokens)} tok`;
      } else {
        if (spBadge) { spBadge.textContent = state.requestBusy ? '计算中' : '待生成'; spBadge.className = 'key-pill pill-muted'; }
        if (spVal) spVal.textContent = '—';
        if (spDur) spDur.textContent = '—';
        if (spTtft) spTtft.textContent = '—';
        if (spTokens) spTokens.textContent = '—';
      }
    }

    if (el('session-cost-summary')) {
      const sessTotalEl = el('sess-cost-total');
      const sessLastEl = el('sess-cost-last');
      const sessSavedEl = el('sess-cost-saved');
      const sessMetaLeft = el('sess-cost-meta-left');
      const sessMetaRight = el('sess-cost-meta-right');

      const turnsArr = buildSessionBillingTurns(d);

      const sc = (typeof calculateSessionCost === 'function' && turnsArr.length > 0)
        ? calculateSessionCost(turnsArr, {
            pricingMode,
            cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs
          })
        : null;

      if (sc && sc.turnsCount > 0) {
        if (sessTotalEl) sessTotalEl.textContent = `≈ ${fmtUSD(sc.totalCostUSD, { precise: true })}`;
        if (sessLastEl) sessLastEl.textContent = `≈ ${fmtUSD(sc.lastTurnCostUSD, { precise: true })}`;
        if (sessSavedEl) sessSavedEl.textContent = sc.cacheSavedUSD > 0 ? fmtUSD(sc.cacheSavedUSD, { precise: true }) : '$0.00';
        if (sessMetaLeft) {
          const topModels = (sc.models || [])
            .slice(0, 2)
            .map(m => `${m.shortLabel} ${m.sharePct}%`)
            .join(' · ');
          sessMetaLeft.textContent = `${sc.turnsCount} 轮请求${topModels ? ` · ${topModels}` : ''}`;
        }
        if (sessMetaRight) {
          sessMetaRight.textContent = `入 ${fmtUSD(sc.inputCostUSD)} · 出 ${fmtUSD(sc.outputCostUSD)} · 缓 ${fmtUSD(sc.cacheCostUSD)}`;
        }
      } else {
        if (sessTotalEl) sessTotalEl.textContent = '—';
        if (sessLastEl) sessLastEl.textContent = '—';
        if (sessSavedEl) sessSavedEl.textContent = '—';
        if (sessMetaLeft) {
          sessMetaLeft.textContent = state.requestBusy ? '读取中…' : '';
        }
        if (sessMetaRight) sessMetaRight.textContent = '';
      }

      // 子代理 / swarm worker / btw 归并：有子会话时显示整树合计，无子会话时完全静默
      const sessTree = el('sess-tree');
      const sessTreeLeft = el('sess-tree-left');
      const sessTreeRight = el('sess-tree-right');
      if (sessTree) {
        const rollups = ANTIGRAVITY_TOKEN_DATA.sessionRollups || {};
        const rootId = rootIdOf(state.route);
        const ru = rootId ? rollups[rootId] : null;
        const childCount = Number(ru?.childCount) || 0;
        if (ru && childCount > 0) {
          const childUSD = rollupCost(ru, 'child');
          if (rootId === state.route) {
            const ownUSD = sc && sc.turnsCount > 0 ? (Number(sc.totalCostUSD) || 0) : rollupCost(ru, 'own');
            if (sessTreeLeft) sessTreeLeft.textContent = `含 ${childCount} 个子代理 · 整树合计 ≈ ${fmtUSD(ownUSD + childUSD)}`;
            if (sessTreeRight) sessTreeRight.textContent = `主 ${fmtUSD(ownUSD)} · 子 ${fmtUSD(childUSD)}`;
          } else {
            const title = String(ru.title || '').trim() || `会话 #${String(rootId).slice(0, 6)}`;
            if (sessTreeLeft) sessTreeLeft.textContent = `子代理会话 · 主会话「${title}」`;
            if (sessTreeRight) sessTreeRight.textContent = `整树 ≈ ${fmtUSD(rollupCost(ru, 'total'))}`;
          }
          if (sessTreeLeft) sessTreeLeft.title = sessTreeLeft.textContent;
          sessTree.hidden = false;
        } else {
          sessTree.hidden = true;
        }
      }
    }

    el('model').textContent = d?.model?.startsWith('MODEL_PLACEHOLDER') ? '模型标识：' + d.model : d?.model || '未返回模型信息';
    if (d?.rawModel && d.rawModel !== d.model) el('model').title = `原始标识：${d.rawModel}`;
    el('request-status').textContent = d?.exceeded ? '输入超限（已失败）' : d?.error ? (d.errorClassification?.shortBadge ? `${d.errorClassification.shortBadge}（已失败）` : '已失败') : d?.compactedSinceLastCall ? '已压缩（估算，下轮更新实测）' : d?.status === 'reported' ? '已返回实际统计' : d?.status === 'estimated' ? '只有本地估算' : '等待统计，未确认执行状态';
    el('actual').textContent = d?.compactedSinceLastCall && d?.actual != null
      ? `约 ${token(d.actual)}${d.preCompactionActual != null ? `（压缩前 ${fmt(d.preCompactionActual)}）` : ''}`
      : d?.actual != null ? token(d.actual) : d?.exceeded ? `>${fmt(d.serviceLimit || 0)}（实际总数未返回）` : '真实用量未知';
    if (d?.exceeded && !d.serviceLimit) el('actual').textContent = '已超限；实际数值未知';
    el('estimate').textContent = d?.estimate ? `约 ${fmt(d.estimate)} · ${d.exceeded ? '已证实低估' : '仅供参考'}` : '未提供';
    el('budget').textContent = token(d?.budget);
    el('service-limit').textContent = d?.serviceLimit ? `${fmt(d.serviceLimit)}（仅该次错误证据）` : '本次没有服务端限制证据';
    el('percent').textContent = d?.percent != null && !danger && !stale
      ? `${d.compactedSinceLastCall ? '约 ' : ''}${d.percent.toFixed(1)}%（${d.compactedSinceLastCall ? '压缩后估算，' : ''}相对 ${d.budget ? short(d.budget) : '服务端'} 预算）`
      : '不提供安全余量百分比';
    el('session-total').textContent = session ? range(session.total) + (incomplete ? ' ＋ 未知内容' : '') : state.scanError ? '扫描未完成' : '扫描中…';
    el('characters').textContent = session ? fmt(session.total.chars) : '—';
    for (const name of ['user', 'assistant', 'thinking', 'tools', 'summaries']) el(name).textContent = session ? range(session.groups[name]) : '—';
    el('system').textContent = session ? range({ low: (session.groups.system?.low || 0) + (session.groups.definitions?.low || 0), high: (session.groups.system?.high || 0) + (session.groups.definitions?.high || 0) }) : '—';
    el('attachment-total').textContent = session ? range(session.attachmentTotal) + (incomplete ? ' ＋ 未知' : '') : '—';
    el('steps').textContent = session ? `${fmt(session.steps)} 条；${session.userMessages} 条用户消息／${session.assistantMessages} 条回复` : '尚未完成全量读取';
    el('coverage').textContent = session ? `${session.attachments.length} 个附件条目（${session.attachments.filter(f => f.source === 'user').length} 个上传、${session.attachments.filter(f => f.source === 'assistant').length} 个模型/工具输出）；${session.attachments.filter(f => f.chars > 0).length} 个已读到文本，${session.unknownFiles} 个含未计内容。${state.scanBusy ? ' 正在重新扫描…' : ''}${state.scanError ? ' 最近重扫失败，当前为旧结果：' + state.scanError : ''}` : state.scanError || '正在扫描整段归档，不依赖页面已加载的聊天条数。';
    el('updated').textContent = `请求统计 ${state.requestAt ? new Date(state.requestAt).toLocaleTimeString() : '未读取'} · 全量扫描 ${state.scan ? new Date(state.scan.scannedAt).toLocaleTimeString() : '未完成'}`;
    el('refresh').disabled = state.scanBusy;
  }

  async function requestPoll(generation, id) {
    state.requestBusy = true;
    const controller = new AbortController(); state.controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const offset = Math.max(0, state.count - 3);
      const csrf = window.__APP_CONFIG__?.csrfToken;
      const pollViaIpc = typeof window.contextMeterAPI?.pollMetadata === 'function'
        ? async () => {
          const res = await window.contextMeterAPI.pollMetadata(id, offset);
          if (!res?.ok) throw new Error(res?.error || '后台尚未就绪');
          return typeof res.json === 'string' ? JSON.parse(res.json) : res.data;
        }
        : null;
      let data = null;
      if (csrf) {
        const response = await fetch('/exa.language_server_pb.LanguageServerService/GetCascadeTrajectoryGeneratorMetadata', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'x-codeium-csrf-token': csrf }, body: JSON.stringify({ cascadeId: id, generatorMetadataOffset: offset, includeMessages: false }), signal: controller.signal });
        if ((response.status === 401 || response.status === 403) && pollViaIpc) {
          data = await pollViaIpc();
        } else {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          data = await response.json();
        }
      } else if (pollViaIpc) {
        data = await pollViaIpc();
      } else {
        throw new Error('后台尚未就绪');
      }
      if (!data || generation !== state.generation || state.disposed) return;
      const prevCount = state.count;
      const rows = data.generatorMetadata || [];
      state.count = rows.length ? offset + rows.length : 0;
      const todayKey = formatLocalYmd(new Date());
      const byKey = state.scan?.session?.turnDateByKey || null;
      const seenKeys = new Set();
      const newlyObservedLiveRows = [];
      for (let i = 0; i < rows.length; i++) {
        const cm = rows[i]?.chatModel;
        if (!cm) continue;
        const lastRetry = Array.isArray(cm.retryInfos) && cm.retryInfos.length > 0 ? cm.retryInfos[cm.retryInfos.length - 1] : null;
        const u = (lastRetry && lastRetry.usage) ? lastRetry.usage : cm.usage;
        if (!u) continue;
        const inp = Math.max(0, Number(u.inputTokens) || 0);
        const cac = Math.max(0, Number(u.cacheReadTokens) || 0);
        const out = Math.max(0, Number(u.outputTokens) || 0);
        if (inp + cac + out <= 0) continue;
        const absIdx = offset + i;
        const stepIndicesStr = Array.isArray(rows[i]?.stepIndices) ? rows[i].stepIndices.join(',') : '';
        const canonicalRid = String(u.responseId || u.messageId || `idx:${absIdx}:${stepIndicesStr}`);
        const stepKey = String(u.responseId || u.messageId || `step:${absIdx}`);
        // responseModel 位于 chatModel 上（v2.31.2），usage 上的同名字段仅作兼容兜底
        const rawModel = String(cm.modelDisplayName || cm.responseModel || u.responseModel || u.model || cm.model || '');
        // 以该轮真实发生日期计价（优先元数据时间戳 → 轨迹扫描 turnDateByKey → 今日兜底）
        const stepIndices = Array.isArray(rows[i]?.stepIndices)
          ? rows[i].stepIndices.map(Number).filter(Number.isFinite)
          : [];
        const stepIdx0 = stepIndices.length > 0 ? stepIndices[0] : null;
        const stepIdxMax = stepIndices.length > 0 ? Math.max(...stepIndices) : null;
        const mappedDate = byKey && (
          (u.responseId && byKey[u.responseId]) ||
          (u.messageId && byKey[u.messageId]) ||
          byKey[`meta:${absIdx}`] ||
          (stepIdx0 != null && byKey[`step:${stepIdx0}`])
        );
        const explicitDate = stepDateKey(rows[i], cm) || mappedDate;
        const prevEntry = state.sessionSteps.get(stepKey);
        const dateKey = explicitDate || (prevEntry?.explicitDate ? prevEntry.dateKey : todayKey);
        const rawRowTs = lastRetry?.createdAt || cm.createdAt || cm.chatStartMetadata?.createdAt || rows[i]?.createdAt || rows[i]?.timestamp || null;
        const rowIso = typeof parseProtoTimestampIso === 'function' ? parseProtoTimestampIso(rawRowTs) : '';
        const rowTsMs = rowIso ? Date.parse(rowIso) : 0;
        const validRowTsMs = Number.isFinite(rowTsMs) && rowTsMs > 0 ? Math.round(rowTsMs) : 0;
        seenKeys.add(stepKey);
        if (prevCount > 0 && absIdx >= prevCount) {
          newlyObservedLiveRows.push({
            rid: canonicalRid,
            rawModel,
            ...(validRowTsMs > 0 ? { stepTimestampMs: validRowTsMs } : {}),
            input: inp,
            cache: cac,
            output: out,
            dateKey: dateKey || todayKey
          });
        }
        state.sessionSteps.set(stepKey, {
          absIdx,
          stepIdx0,
          stepIdxMax,
          createdAtMs: validRowTsMs,
          rid: canonicalRid,
          rawModel,
          input: inp,
          cache: cac,
          output: out,
          dateKey,
          explicitDate: Boolean(explicitDate || prevEntry?.explicitDate)
        });
      }
      // 回退 / 编辑早先轮次后：清除已不存在的轮次（索引越界或同一索引已被新响应替换）
      const visibleEnd = offset + rows.length;
      let maxSeenRowStepIdx = null;
      for (let i = 0; i < rows.length; i++) {
        const sArr = Array.isArray(rows[i]?.stepIndices) ? rows[i].stepIndices : [];
        for (let j = 0; j < sArr.length; j++) {
          const sv = Number(sArr[j]);
          if (Number.isFinite(sv)) {
            maxSeenRowStepIdx = maxSeenRowStepIdx == null ? sv : Math.max(maxSeenRowStepIdx, sv);
          }
        }
      }
      const trajectoryShrank = prevCount > 0 && state.count < prevCount;
      let minPrunedStepIdx = null;
      for (const [key, step] of state.sessionSteps) {
        if (step.absIdx >= visibleEnd || (step.absIdx >= offset && !seenKeys.has(key))) {
          const isRewindPrune = step.absIdx >= visibleEnd ||
            trajectoryShrank ||
            (maxSeenRowStepIdx != null && step.stepIdx0 != null && Number.isFinite(step.stepIdx0) && step.stepIdx0 > maxSeenRowStepIdx);
          if (isRewindPrune && step.stepIdx0 != null && Number.isFinite(step.stepIdx0)) {
            minPrunedStepIdx = minPrunedStepIdx == null ? step.stepIdx0 : Math.min(minPrunedStepIdx, step.stepIdx0);
          }
          state.sessionSteps.delete(key);
        }
      }
      if (minPrunedStepIdx != null) {
        state.rewindPrunedStepIdx = state.rewindPrunedStepIdx == null
          ? minPrunedStepIdx
          : Math.min(state.rewindPrunedStepIdx, minPrunedStepIdx);
        state.rewindEpoch++;
        state.scanNext = 0;
      } else if (trajectoryShrank) {
        state.rewindEpoch++;
        state.scanNext = 0;
      }
      const prevLatestStatus = state.latest?.status || '';
      const prevLatestStep = state.latest?.lastStepIndex ?? null;
      for (let i = rows.length - 1; i >= 0; i--) {
        const value = summarize(rows[i], {
          previousValidContext: state.latest,
          cascadeModelConfigs: ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs
        });
        if (value) {
          state.latest = withStepError(value, rows[i]);
          break;
        }
      }
      state.requestAt = Date.now(); state.requestError = '';
      const activeLocalLedger = Boolean(quotaHostState.apiKeyStatus?.active || isManagedTeamActiveNow());
      if (newlyObservedLiveRows.length > 0 && activeLocalLedger) {
        void reportNewLiveApiKeyTurns(id, newlyObservedLiveRows);
      } else if (
        prevCount === 0 &&
        state.count > 0 &&
        activeLocalLedger &&
        Date.now() - lastHistorySync > 4000
      ) {
        lastHistorySync = Date.now();
        void syncTokenHistoryFromHost(false);
      }
      const stepTsMs = state.latest?.stepTimestampMs ?? null;
      const isRecentStepTs = Number.isFinite(stepTsMs) && Math.abs(Date.now() - stepTsMs) <= 120000;
      const isFreshFirstPollExhaustion = prevCount === 0 &&
        state.count === 1 &&
        (isRecentStepTs || (stepTsMs === null && state.routeIsFreshNewChat === true));
      const isFreshLiveTransition = prevCount > 0 &&
        (prevLatestStatus !== 'quota_exhausted' || state.latest?.lastStepIndex !== prevLatestStep);
      const isFreshExhaustion = state.latest?.status === 'quota_exhausted' && (isFreshFirstPollExhaustion || isFreshLiveTransition);
      if (isFreshExhaustion) {
        if (isManagedTeamActiveNow()) {
          pendingTeamExhaustion = null;
          maybeRecordTeamExhaustionSnapshot(id, state.latest, Date.now());
        } else if (!quotaHostState.loaded) {
          pendingTeamExhaustion = { convId: id, summary: state.latest, observedAt: Date.now() };
        }
      } else if (pendingTeamExhaustion && pendingTeamExhaustion.convId === id && state.latest?.status !== 'quota_exhausted') {
        pendingTeamExhaustion = null;
      }
      if (
        state.count > prevCount &&
        !quotaHostState.apiKeyStatus?.active &&
        typeof window !== 'undefined' &&
        typeof window.contextMeterAPI?.getQuotaStatus === 'function' &&
        Date.now() - quotaHostState.lastSyncAt > 8000
      ) {
        void syncQuotaStatus(false);
      }
    } catch (e) { if (generation === state.generation && !state.disposed) state.requestError = e.name === 'AbortError' ? '读取超时' : e.message; }
    finally { clearTimeout(timeout); state.controllers.delete(controller); if (generation === state.generation && !state.disposed) { state.requestBusy = false; state.requestNext = Date.now() + (document.hidden ? 15000 : 3000); render(); } }
  }

  async function scan(generation, id, force = false) {
    state.scanBusy = true; render();
    const scanRewindEpoch = state.rewindEpoch;
    try {
      let result;
      if (window.contextMeterAPI?.scan) result = await window.contextMeterAPI.scan(id, force);
      else if (window.__AGContextMeterLive) {
        const live = window.__AGContextMeterLive, controller = new AbortController(); state.controllers.add(controller);
        const timeout = setTimeout(() => controller.abort(), 180000);
        try { const response = await fetch(`http://127.0.0.1:${live.port}/scan`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AG-Context-Token': live.token }, body: JSON.stringify({ id, force }), signal: controller.signal }); if (!response.ok) throw new Error(`扫描接口 HTTP ${response.status}`); result = await response.json(); }
        finally { clearTimeout(timeout); state.controllers.delete(controller); }
      } else throw new Error('完整重启 Antigravity 后启用附件扫描');
      if (generation !== state.generation || state.disposed) return;
      if (!result?.ok) throw new Error(result?.error || '扫描未返回有效结果');
      const scanData = typeof result.json === 'string' ? JSON.parse(result.json) : result.data;
      if (!scanData) throw new Error('扫描未返回有效结果');
      state.scan = scanData; state.scanError = '';
      // 当全量轨迹扫描返回 turnDateByKey 时，回填先前仅按今日兜底计价的历史轮次真实日期
      const scannedDates = scanData?.session?.turnDateByKey;
      if (scannedDates && typeof scannedDates === 'object' && state.sessionSteps.size > 0) {
        for (const [key, step] of state.sessionSteps) {
          if (step.explicitDate) continue;
          const dk = scannedDates[key] || scannedDates[`meta:${step.absIdx}`] || (step.stepIdx0 != null ? scannedDates[`step:${step.stepIdx0}`] : null);
          if (dk && /^\d{4}-\d{2}-\d{2}$/.test(dk)) {
            step.dateKey = dk;
            step.explicitDate = true;
          }
        }
      }
      // 同步活动会话的 CHECKPOINT 压缩计费步骤（独立存放，绝不污染 state.sessionSteps 或上下文环估算）
      const rawCheckpoints = Array.isArray(scanData?.session?.checkpointSteps)
        ? scanData.session.checkpointSteps
        : (Array.isArray(scanData?.checkpointSteps) ? scanData.checkpointSteps : null);
      const newlyObservedCheckpointRows = [];
      if (rawCheckpoints !== null) {
        if (state.rewindEpoch === scanRewindEpoch) {
          state.rewindPrunedStepIdx = null;
        }
        const hadBaseline = state.checkpointBaselineReady === true;
        const todayKey = formatLocalYmd(new Date());
        const nextCheckpointSteps = new Map();
        for (let i = 0; i < rawCheckpoints.length; i++) {
          const norm = normalizeSessionCheckpointStep(rawCheckpoints[i], scannedDates, todayKey);
          if (!norm) continue;
          nextCheckpointSteps.set(norm.rid, norm);
          if (!state.seenCheckpointRids.has(norm.rid)) {
            state.seenCheckpointRids.add(norm.rid);
            const isNewSinceRouteOpen = hadBaseline ||
              state.routeIsFreshNewChat === true ||
              (norm.createdAtMs > 0 && state.routeEnteredAt > 0 && norm.createdAtMs >= state.routeEnteredAt);
            if (isNewSinceRouteOpen) {
              newlyObservedCheckpointRows.push({
                rid: norm.rid,
                rawModel: norm.rawModel,
                ...(norm.createdAtMs > 0 ? { stepTimestampMs: norm.createdAtMs } : {}),
                input: norm.input,
                cache: norm.cache,
                output: norm.output,
                dateKey: norm.dateKey || todayKey
              });
            }
          }
        }
        state.sessionCheckpointSteps = nextCheckpointSteps;
        state.checkpointBaselineReady = true;
      }
      if (scanData.scannedAt >= state.requestAt && scanData.latest) {
        const prevLatest = state.latest;
        const nextLatest = { ...scanData.latest };
        // 热重载兼容：未重启的 v2.9 主进程 scan() 缺少 rawModel / tokenBreakdown，且无法识别 M525..528 / M667 / M681
        if (!nextLatest.rawModel) {
          if (typeof nextLatest.model === 'string' && nextLatest.model.startsWith('MODEL_')) {
            nextLatest.rawModel = nextLatest.model;
          } else if (!nextLatest.model || nextLatest.model === prevLatest?.model) {
            nextLatest.rawModel = prevLatest?.rawModel || nextLatest.model || '';
          } else {
            nextLatest.rawModel = nextLatest.model;
          }
        }
        if (nextLatest.tokenBreakdown == null) {
          nextLatest.tokenBreakdown = !nextLatest.exceeded && prevLatest?.tokenBreakdown ? prevLatest.tokenBreakdown : null;
        }
        if (nextLatest.lastStepIndex == null && prevLatest?.lastStepIndex != null) {
          nextLatest.lastStepIndex = prevLatest.lastStepIndex;
        }
        if (typeof resolveModelDisplayLabel === 'function') {
          const resolvedLbl = resolveModelDisplayLabel(nextLatest.rawModel || nextLatest.model || '', ANTIGRAVITY_TOKEN_DATA.cascadeModelConfigs);
          if (resolvedLbl) nextLatest.model = resolvedLbl;
        }
        state.latest = nextLatest;
        state.requestAt = scanData.scannedAt;
      }
      state.latest = withStepError(state.latest);
      renderFiles(scanData.session);
      if (newlyObservedCheckpointRows.length > 0) {
        const activeLocalLedger = Boolean(quotaHostState.apiKeyStatus?.active || isManagedTeamActiveNow());
        if (activeLocalLedger) {
          void reportNewLiveApiKeyTurns(id, newlyObservedCheckpointRows);
        }
      }
    } catch (e) { if (generation === state.generation && !state.disposed) state.scanError = e.message; }
    finally { if (generation === state.generation && !state.disposed) { state.scanBusy = false; state.scanNext = state.rewindEpoch !== scanRewindEpoch ? 0 : Date.now() + (document.hidden ? 60000 : 10000); render(); } }
  }

  let lastHistorySync = 0;
  let lastQuotaSync = 0;
  let lastQuotaClockRenderAt = 0;
  function tick() {
    const id = route();
    if (id !== state.route) {
      const wasHome = state.hasInitializedRoute === true && !state.route;
      const alreadyArchived = Boolean(id && ANTIGRAVITY_TOKEN_DATA.sessionRollups && ANTIGRAVITY_TOKEN_DATA.sessionRollups[id]);
      for (const controller of state.controllers) controller.abort(); state.controllers.clear(); state.generation++;
      state.sessionSteps.clear();
      state.sessionCheckpointSteps.clear();
      state.seenCheckpointRids.clear();
      pendingTeamExhaustion = null;
      Object.assign(state, {
        hasInitializedRoute: true,
        route: id,
        routeEnteredAt: Date.now(),
        routeIsFreshNewChat: Boolean(id && wasHome && !alreadyArchived),
        checkpointBaselineReady: false,
        rewindPrunedStepIdx: null,
        rewindEpoch: 0,
        count: 0,
        latest: null,
        requestAt: 0,
        requestError: '',
        requestBusy: false,
        requestNext: 0,
        scanBusy: false,
        scanNext: 0,
        scanError: '',
        scan: null
      });
      toggle(false); hideContextTooltip(); renderFiles(null); render();
      void syncTokenHistoryFromHost(!legacyIpcDetected);
    } else if (!state.hasInitializedRoute) {
      state.hasInitializedRoute = true;
    }
    if (id && !state.requestBusy && Date.now() >= state.requestNext) void requestPoll(state.generation, id);
    if (id && !state.scanBusy && Date.now() >= state.scanNext) void scan(state.generation, id);
    if (Date.now() - lastHistorySync > 15000) {
      lastHistorySync = Date.now();
      void syncTokenHistoryFromHost(false);
    }
    if (
      !document.hidden &&
      typeof window !== 'undefined' &&
      typeof window.contextMeterAPI?.getQuotaStatus === 'function' &&
      Date.now() - lastQuotaSync > 45000
    ) {
      lastQuotaSync = Date.now();
      void syncQuotaStatus(false);
    }
    if (!document.hidden && !el('panel-quota')?.hidden && Date.now() - lastQuotaClockRenderAt >= 15000) {
      lastQuotaClockRenderAt = Date.now();
      renderQuotaCapsuleAndPanel(false);
    }
  }

  setTimeout(() => { if (!state.disposed) void syncQuotaStatus(false); }, 60);

  const timer = setInterval(tick, 500);
  globalThis.__AGContextMeter = {
    version: METER_VERSION,
    ensureAlive: () => {
      if (state.disposed) return false;
      ensureHostDocked();
      updateResponsiveLayout();
      render();
      return true;
    },
    theme: () => resolveTheme(),
    setTheme: mode => { currentThemeMode = mode; try { localStorage.setItem('ag_theme_mode', mode); } catch {}; applyTheme(); },
    getPricingMode: () => pricingMode,
    setPricingMode,
    togglePricingMode,
    getCustomColors: () => ({ ...customColors }),
    setCustomColor,
    resetCustomColors,
    resetHeatmapLevels,
    getHeatPreset: () => heatPreset,
    setHeatPreset,
    getHeatPalette: () => getEffectiveHeatmapScale(),
    getActivePickerSlot: () => activePickerSlot,
    openColorPicker,
    closeColorPicker,
    applyPickerHex,
    switchHeatView,
    getActiveHeatView: () => activeHeatView,
    renderHeatmapMonthly,
    renderHeatmapYearly,
    updateHeatTabThumb,
    setTokenHistoryForTest: (payload, opts = {}) => {
      initialWindowHistoryApplied = true;
      if (!opts.preserveRollups) {
        legacyIpcDetected = false;
        ANTIGRAVITY_TOKEN_DATA.dailyMap = {};
        delete ANTIGRAVITY_TOKEN_DATA.pricingSchemaVersion;
        delete ANTIGRAVITY_TOKEN_DATA.sessionRollups;
        delete ANTIGRAVITY_TOKEN_DATA.childToRoot;
        delete ANTIGRAVITY_TOKEN_DATA.topSessions;
        if (ANTIGRAVITY_TOKEN_DATA.summary) {
          delete ANTIGRAVITY_TOKEN_DATA.summary.rootSessionCount;
          delete ANTIGRAVITY_TOKEN_DATA.summary.subagentSessionCount;
        }
      }
      return applyTokenHistoryPayload(payload);
    },
    syncTokenHistoryForTest: force => syncTokenHistoryFromHost(force),
    setQuotaStatusForTest: payload => applyQuotaStatusPayload(payload),
    syncQuotaStatusForTest: force => syncQuotaStatus(force),
    saveApiKeyAnchorForTest: (bal, warn) => saveApiKeyAnchorValue(bal, warn),
    clearApiKeyAnchorForTest: () => clearActiveApiKeyAnchor(),
    setApiKeyHiddenForTest: hidden => setActiveApiKeyHidden(hidden),
    getApiKeyLedgersForTest: () => JSON.parse(JSON.stringify(apiKeyLedgerStore)),
    getAccountQuotasForTest: () => JSON.parse(JSON.stringify(accountQuotaStore)),
    renderQuotaForTest: () => renderQuotaCapsuleAndPanel(true),
    syncWcoForTest: () => syncWindowControlsOverlay(),
    getTokenHistorySnapshotForTest: () => JSON.parse(JSON.stringify(ANTIGRAVITY_TOKEN_DATA)),
    getSessionStepsForTest: () => Array.from(state.sessionSteps.entries()).map(([key, v]) => ({ key, ...v })),
    getSessionCheckpointStepsForTest: () => Array.from(state.sessionCheckpointSteps.entries()).map(([key, v]) => ({ key, ...v })),
    getTimelineWindow: () => {
      const w = computeTimelineWindow();
      return {
        firstUseDate: w.firstStr,
        winStart: formatLocalYmd(w.winStart),
        winEnd: formatLocalYmd(w.winEnd),
        totalDays: w.totalDays,
        canPrev: w.canPrev,
        canNext: w.canNext
      };
    },
    repositionPanelsForTest: () => positionFloatingPanels(),
    getLayoutMode: () => state.layoutMode,
    setAvailableWidthForTest: width => {
      const next = computeNextLayoutMode(width, state.layoutMode);
      applyLayoutMode(next);
      return state.layoutMode;
    },
    snapshot: () => ({ route: state.route, count: state.count, latest: state.latest, effectiveLatest: getEffectiveLatest(), scan: state.scan, requestError: state.requestError, scanError: state.scanError, scanBusy: state.scanBusy, layoutMode: state.layoutMode }),
    dispose() {
      state.disposed = true;
      for (const controller of state.controllers) controller.abort();
      clearInterval(timer);
      if (vaultState.pendingDeleteTimer) {
        clearTimeout(vaultState.pendingDeleteTimer);
        vaultState.pendingDeleteTimer = null;
      }
      if (vaultState.pendingAccountDeleteTimer) {
        clearTimeout(vaultState.pendingAccountDeleteTimer);
        vaultState.pendingAccountDeleteTimer = null;
      }
      if (layoutRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(layoutRaf);
      syncHostStackingElevation(false);
      try { themeObserver?.disconnect(); } catch {}
      try { resizeObserver?.disconnect(); } catch {}
      try { hostDomObserver?.disconnect(); } catch {}
      try {
        window.removeEventListener?.('resize', onWindowResize);
        window.removeEventListener?.('focus', onWindowFocus);
        window.removeEventListener?.('blur', onWindowBlur);
        window.removeEventListener?.('mousemove', onPointerMove);
        window.removeEventListener?.('mouseup', onPointerUp);
        navigator?.windowControlsOverlay?.removeEventListener?.('geometrychange', onWindowResize);
      } catch {}
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('click', outside, true);
      document.removeEventListener('keydown', escape);
      try { document.getElementById('ag-wco-spacer')?.remove?.(); } catch {}
      try { document.getElementById('ag-topbar-host-fix')?.remove?.(); } catch {}
      host.remove();
    }
  };
  tick();
})();
