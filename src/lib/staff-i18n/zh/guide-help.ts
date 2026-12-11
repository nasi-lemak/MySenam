// The Chinese of the staff dictionary's guide-help area: the same keys as the English
// in ../guide-help.ts, which is authoritative. In the browser every area's Chinese
// comes together, when the dashboard is read in it (lib/staff-i18n/deferred.ts).

import type en from "../guide-help";

const zh: Record<keyof typeof en, string> = {
  "gh.discoverHeading": "发现 MySenam 还能做什么",

  "gh.tip.name": "帮助：{question}",
  "gh.tip.close": "关闭",
  "gh.tip.loading": "正在加载帮助…",
  "gh.tip.failed": "无法加载帮助内容。",
  "gh.tip.basis": "根据本场馆已保存的设置编写。",
  "gh.tip.openGuide": "在指南中打开",

  "gh.q.buffers": "预订缓冲时间是如何运作的？",
  "gh.q.shared": "共享和关联设施是如何运作的？",
  "gh.q.unattended": "无人值守入场是如何运作的？",
  "gh.q.peak": "高峰与非高峰价格是如何运作的？",
  "gh.q.dated": "从之后某日起生效的价格是如何运作的？",
  "gh.q.discounts": "折扣、优惠价和促销码是如何配合的？",
  "gh.q.plans": "会员资格有什么作用：预订特权还是参与资格？",
  "gh.q.covers": "会员资格涵盖什么？",
  "gh.q.passes": "次卡是如何运作的？",
  "gh.q.guardians": "监护人和审批是如何运作的？",
  "gh.q.refunds": "取消预订时，谁来退什么？",
  "gh.q.cannot": "为什么这位顾客无法预订这个？",
  "gh.q.coach": "如何指派另一位教练？",
  "gh.q.tests": "什么是测试预订？",

  "gh.disc.intro":
    "MySenam 能做、但本场馆尚未使用的功能。这些建议来自对您的设置和回答所做的简单规则判断：不会替您开启任何功能，您搁置的建议也不会再次出现。",
  "gh.disc.suggestions": "建议（{n}）",
  "gh.disc.setUp": "开始设置",
  "gh.disc.notForUs": "不适合我们",
  "gh.disc.how": "它如何运作",
  "gh.disc.needs": "需要{services}。",
  "gh.disc.instead": "替代方案：{text}",
  "gh.disc.limit": "限制：{text}",
  "gh.disc.working": "正在保存…",

  "gh.catalog.heading": "MySenam 的全部功能",
  "gh.catalog.intro": "MySenam 具备的所有功能，按领域列出，并说明各自需要什么。标为暂不支持的功能列出来是为了让您知道可以怎么做；它们无法在这里设置。",
  "gh.catalog.counts": "使用中 {inUse} 项，可用 {available} 项，暂不支持 {unsupported} 项",
  "gh.catalog.suggested": "已在上方建议",
  "gh.state.inUse": "使用中",
  "gh.state.available": "可用",

  "gh.avail.now": "现在可用",
  "gh.avail.configuration": "配置后可用",
  "gh.avail.integration": "需要外部集成",
  "gh.avail.approval": "需要运营方批准",
  "gh.avail.unsupported": "暂不支持",

  "gh.integ.billplz": "Billplz",
  "gh.integ.stripe": "Stripe",
  "gh.integ.email": "电子邮件服务",
  "gh.integ.whatsapp": "WhatsApp",
  "gh.integ.myinvois": "MyInvois",
  "gh.integ.entry-device": "您自己的门或闸机",

  "gh.group.booking": "预订",
  "gh.group.pricing": "价格与折扣",
  "gh.group.memberships": "会员、次卡与储值",
  "gh.group.programmes": "课程、教练与赛事",
  "gh.group.access": "入场与安全",
  "gh.group.people": "人员与员工",
  "gh.group.money": "付款与退款",
  "gh.group.communication": "消息通知",
  "gh.group.compliance": "税务与合规",
  "gh.group.multi-branch": "分店与正式上线",
  "gh.group.reporting": "报表与导出",
  "gh.group.integrations": "与其他服务的连接",
  "gh.group.platform": "语言与应用",
};

export default zh;
