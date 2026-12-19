import type home from "../home";

/** Chinese for lib/phrases/home.ts: typed against its English, so a phrase missing here does not compile. */
const ZH: Record<keyof typeof home, string> = {
  "home.mode.label": "你想做什么？",
  "home.mode.venueBody": "预订球场与设施",
  "home.mode.classBody": "学习、训练、进步",
  "home.mode.gameBody": "认识新朋友，一起运动",
  "home.mode.dropin": "随到随玩",
  "home.mode.dropinBody": "直接入场，动起来",
  "home.go.venue": "查找可订时段",
  "home.go.class": "查找课程",
  "home.go.game": "查找活动",
  "home.go.dropin": "查找可直接入场的地方",
  "home.field.activity": "项目",
  "home.field.anyActivity": "所有项目",
  "home.needsActivity": "请选择一个项目以查找空档。",
  "home.field.where": "地点",
  "home.field.wherePh": "区域或地点，留空则不限",
  "home.field.nearYou": "你附近",
  "recent.title": "最近的搜索",
  "recent.near": "{where}附近",
  "recent.nearYou": "你附近",
  "recent.remove": "从最近的搜索中删除{search}",
  "recent.clear": "全部清除",
  "recent.note": "只保存在这台设备上，绝不保存到你的账户。",
  "recent.cleared": "最近的搜索已清除。",
  "home.field.anywhere": "改为不限地点",
  "home.field.when": "日期",
  "home.field.time": "时间",
  "home.field.level": "水平",
  "home.field.length": "时长",
  "home.field.usualLength": "常规时长",
  "home.more": "更多选项",
  "home.fewer": "收起选项",
  "home.dropin.note": "能否直接入场由各场馆当天决定；会员和持票者可能优先。",
};

export default ZH;
