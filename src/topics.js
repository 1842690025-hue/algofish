export const TOPICS = [
  {
    id: 'reproductive-ethics',
    title: '生育伦理',
    streams: [
      ['自主', '选择', '分期', '例外', '世俗', '公费', '避孕教育', '个人决定', '即时决定', '自愿生育'],
      ['干预', '反堕', '全禁', '一律禁止', '信仰', '自费', '禁欲教育', '共同决定', '强制等待', '生育义务'],
    ],
  },
  {
    id: 'gender-relations',
    title: '性别关系',
    streams: [
      ['免礼', '均摊', '共育', '均分', '财产共有', '冠母姓', '独立', '自由择业', '婚育自主', '离婚自由'],
      ['重礼', '男方买单', '母亲主带', '分工', '分别财产', '冠父姓', '供养', '按性分工', '家族安排', '限制离婚'],
    ],
  },
  {
    id: 'labor-relations',
    title: '劳资关系',
    streams: [
      ['加薪', '双休', '罢工', '稳岗', '直聘', '保底', '休息', '集体谈判', '雇员认定', '平台缴费'],
      ['冻薪', '单休', '禁罢', '裁员', '外包', '纯计件', '加班', '个别谈判', '独立承包', '个人缴费'],
    ],
  },
  {
    id: 'animal-protection',
    title: '动物保护',
    streams: [
      ['投喂', '放归', '绝育', '禁杀', '公费救助', '领养', '动物优先', '禁食猫狗', '禁演', '拒用皮草'],
      ['禁喂', '收容', '捕杀', '安乐死', '民间自担', '购买', '生态优先', '允许食用', '表演', '使用皮草'],
    ],
  },
  {
    id: 'same-sex-marriage',
    title: '同性婚姻',
    streams: [
      ['同婚', '平权', '多元', '收养', '共同收养', '能力优先', '亲权承认', '世俗立法', '跨境认可', '立即立法'],
      ['禁婚', '民事结合', '传统', '禁止收养', '单方收养', '异性双亲', '血缘优先', '宗教立法', '拒绝认可', '暂缓立法'],
    ],
  },
  {
    id: 'education-equity',
    title: '教育公平',
    streams: [
      ['就近', '摇号', '混班', '综评', '轮岗', '随迁', '减负', '晚分流', '公办优先', '弱校优先'],
      ['择校', '考试', '分层', '统考', '定岗', '回籍', '加练', '早分流', '民办并重', '平均投入'],
    ],
  },
  {
    id: 'holiday-policy',
    title: '假期治理',
    streams: [
      ['调休', '连休', '加假', '统一', '带薪', '加班费', '折现', '节前补班', '春节优先', '高速免费'],
      ['不调休', '分段休', '照旧', '错峰', '无薪', '补休', '结转', '节后补班', '国庆优先', '高速收费'],
    ],
  },
  {
    id: 'retirement-pension',
    title: '退休与养老',
    streams: [
      ['延退', '自选', '渐进', '工龄', '同龄', '返聘', '补缴', '按岗区分', '多缴多领', '财政补贴'],
      ['照旧', '统一', '一步到位', '年龄', '分龄', '限制返聘', '只能续缴', '一律同龄', '定额发放', '提高费率'],
    ],
  },
  {
    id: 'nailong-culture',
    title: '奶龙文化',
    streams: [
      ['奶萌', '治愈', '上头', '魔性', '抽象', '二创', '接梗', '出圈', '联名', '存图'],
      ['低幼', '闹心', '下头', '吵闹', '尬梗', '魔改', '跳过', '刷屏', '圈钱', '屏蔽'],
    ],
  },
  {
    id: 'zodiac-personality',
    title: '星座性格',
    streams: [
      ['挺准', '共鸣', '自省', '指引', '合拍', '破冰', '安心', '消遣', '仪式感', '命中注定'],
      ['巧合', '套话', '暗示', '误导', '看相处', '贴标签', '焦虑', '迷信', '智商税', '事在人为'],
    ],
  },
];

// Use repeated slots for new topics so existing topics keep their first location.
const PAGE_TOPIC_IDS = [
  ['reproductive-ethics', 'gender-relations', 'labor-relations'],
  ['animal-protection', 'same-sex-marriage', 'education-equity'],
  ['holiday-policy', 'nailong-culture', 'animal-protection'],
  ['retirement-pension', 'zodiac-personality', 'gender-relations'],
];
const topicsById = new Map(TOPICS.map(topic => [topic.id, topic]));

export function topicForPage(communityIndex, pageIndex) {
  return topicsById.get(PAGE_TOPIC_IDS[communityIndex]?.[pageIndex])
    ?? TOPICS[(communityIndex * 3 + pageIndex) % TOPICS.length];
}
