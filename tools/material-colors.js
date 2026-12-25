// Draft swatches derived from ERP names. Require visual approval before publishing.
const colors=new Map(`
乌云灰 595b63 云雾灰 c3c6c7 云雾蓝 a1b7c8 冬日蓝 6c8fb0 冰湖绿 93bbb4 南瓜橘 c86a36
卡其 b59c77 卡其格 aa977d 卡其绿 848260 咖棕 705044 咖绿 696249 咖色 795747 墨绿 254639 墨蓝 27384c
复古棕驼 986e50 复古蓝 577793 大象灰 88827b 奶昔白 f3ecda 小鸡黄 f3db7a 小麦驼 c6a475 巧克力 57392e
晚樱粉 c98f97 暗咖 45332e 暮灰 77747a 本白 f7f6ed 松柏绿 406653 梨白 f2f0e2 棕拼紫 76545b 棕拼蓝 6a5c55
榛果棕 896046 樱花粉 eac0c6 橡木灰 999386 浅沙黄 e2cca1 浅灰 c9c9c9 浅灰蓝 b5c2cf 浅米灰 d8d3c8
浅米绿 d7daca 浅花灰 c3c1bd 海军蓝 233653 深军绿 464b35 深咖 513c34 深咖色 513c34 深棕 5d4031
深橄榄绿 515235 深灰 535458 深灰色 535458 深焙棕 593927 深藏青 1c2434 深铁灰 44484d 灰咖 8a7569
灰拼蓝 778798 灰杏 d4c3b0 灰绿 8b998c 炭灰棕 5f554d 烟灰蓝 788899 牛乳白 f6f3e6 牛仔蓝 496f94
砂糖桔 eb893f 碳灰 454548 秋杏色 d4ae85 米灰 c6bfb1 米白 f2ebdc 米花灰 bdb9ae 绿咖格 655f48
羊毛白 eee9de 苍艾 8c9d84 苔绿 7a8050 苦茶咖 6c4d3a 茄紫 5a3657 茶棕咖 805842 草木灰 959483
蓝色 4679ab 薄暮灰 89868c 薄荷绿 b2d7c0 藏青 253047 藤棕 957458 豆沙粉 bd8589 银灰色 bbbdc2
陶棕 a26446 雨夜灰 464d59 雾霾蓝 829caf 霜灰色 cdd0d1 驼色 b68f67 麻本色 cdc2aa 黑灰 393a3e
黑灰色 393a3e 黑碳灰 323337 黑色 1b1b1b 鼠灰 808080
`.trim().split(/\s+(?=[^\x00-\x7F])/u).map(pair=>pair.split(' ')))
module.exports=color=>{
  const hex=colors.get(color)
  if(!/^[0-9a-f]{6}$/.test(hex))throw Error('色点待核对：'+color)
  return '#'+hex
}
