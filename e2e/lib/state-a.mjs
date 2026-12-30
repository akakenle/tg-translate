/** Web A 本地缓存里的假聊天。base 是 Web A 自己生成的空白状态（见 e2e/README.md）。 */
import {readFileSync} from 'node:fs';

const base = JSON.parse(readFileSync(new URL('../fixtures/web-a-base.json', import.meta.url), 'utf8'), (_, v) => v?.$bigint ? Number(v.$bigint) : v);

const styled = (text, parts) => ({text, entities: parts.map(([type, part]) => ({type, offset: text.indexOf(part), length: part.length}))});

export function stateForA(now = Math.floor(Date.now() / 1000)) {
  const T = now - 7200;
  const message = (chatId, id, from, at, text, extra = {}) => ({
    id, chatId, date: at, isOutgoing: from === '1', senderId: from,
    content: {text: typeof text === 'string' ? {text} : text, ...extra.content}, ...extra.message
  });
  const filler = Array.from({length: 70}, (_, i) => message('777', i + 1, i % 4 === 3 ? '1' : '777', T - 90000 + i * 200,
    i % 4 === 3 ? `Noted, item ${i + 1}` : `${i + 1}번째 샘플은 지난주에 보냈어요. 확인 부탁드려요!`));
  const reply = (id) => ({message: {replyInfo: {type: 'message', replyToMsgId: id}}});
  const lists = {
    // 最后 14 条未读
    778: Array.from({length: 54}, (_, i) => message('778', i + 1, i % 4 === 3 ? '1' : '778', T - 80000 + i * 200,
      i % 4 === 3 ? `Got it, ${i + 1}` : `${i + 1}번 상자는 어제 창고에서 나갔어요. 도착하면 알려 주세요!`)),
    777: [
      ...filler,
      message('777', 101, '1', T, 'Hi Jisoo, did you get the samples?'),
      message('777', 102, '777', T + 60, '네 어제 받았어요! 근데 하나가 좀 깨져 있더라고요 ㅠㅠ'),
      message('777', 103, '777', T + 70, '사진 보내드릴게요'),
      message('777', 104, '1', T + 200, 'Sorry about that. Which one is broken?'),
      message('777', 105, '777', T + 260, '파란색이요. 교환 가능할까요?', reply(104)),
      message('777', 106, '777', T + 300, styled('혹시 이 링크 맞나요? https://example.com/item/42 그리고 @seller_kim 한테도 물어봤는데 코드는 AB-1029 래요. 비밀인데 할인 돼요', [
        ['MessageEntityUrl', 'https://example.com/item/42'], ['MessageEntityMention', '@seller_kim'], ['MessageEntityCode', 'AB-1029'],
        ['MessageEntitySpoiler', '비밀인데'], ['MessageEntityBold', '할인']])),
      message('777', 107, '777', T + 310, '첫 번째 줄이에요\n두 번째 줄\n\n마지막 줄입니다'),
      message('777', 108, '777', T + 320, 'ok thanks!'),
      message('777', 109, '777', T + 330, 'ㅋㅋㅋㅋ'),
      message('777', 111, '777', T + 350, '수정된 메시지예요', {message: {isEdited: true, editDate: T + 400}}),
      message('777', 112, '777', T + 360, styled('이거 돌려보세요\nconsole.log("안녕")\n그럼 돼요', [['MessageEntityPre', 'console.log("안녕")']])),
      message('777', 114, '777', T + 400, '그럼 내일 3시에 봬요', {message: {reactions: {canSeeList: true, results: [{count: 1, reaction: {type: 'emoji', emoticon: '👍'}}], recentReactions: []}}})
    ],
    '-5000': [
      message('-5000', 201, '801', T, '明日の打ち合わせ、何時からでしたっけ？'),
      message('-5000', 202, '801', T + 10, '了解です'),
      message('-5000', 203, '802', T + 60, '저는 2시로 알고 있어요'),
      message('-5000', 204, '1', T + 100, 'Yes, 2pm. I will send the link.'),
      message('-5000', 205, '801', T + 330, '大丈夫'),
      message('-5000', 206, '802', T + 340, '넵 감사합니다~', reply(204))
    ],
    // 显示作者头像的频道：页面上和群几乎一样，只是每条都有浏览量
    '-1000000006000': [
      message('-1000000006000', 601, '801', T, '新商品のお知らせです'),
      message('-1000000006000', 602, '801', T + 50, '本日19時から配信します')
    ].map((m) => ({...m, viewsCount: 1200, isChannelPost: true})),
    777000: [message('777000', 401, '777000', T, 'Login code: 12345. 로그인 코드를 다른 사람에게 알려주지 마세요!')]
  };
  const UNREAD = {778: 14};
  const store = (chatId, list) => {
    const ids = list.map((m) => m.id);
    const last = ids.at(-1), unread = UNREAD[chatId] ?? 0;
    return {
      byId: Object.fromEntries(list.map((m) => [m.id, m])), ephemeralById: {}, anchoredById: {},
      threadsById: {'-1': {
        localState: {lastViewportIds: ids, listedIds: ids, ...(chatId === '777' && {pinnedIds: [60, 40, 20]})},
        threadInfo: {isCommentsInfo: false, chatId, threadId: -1, lastMessageId: last},
        readState: {unreadCount: unread, lastReadInboxMessageId: last - unread, lastReadOutboxMessageId: last}
      }}
    };
  };
  /** 带话题的群：话题编号 → 里面的消息。 */
  const FORUM = '-1000000007000';
  const topics = Object.fromEntries([[11, 1001, 70], [12, 1101, 40]].map(([top, first, count]) => [top, Array.from({length: count}, (_, i) => message(
    FORUM, first + i, i % 5 === 4 ? '1' : String(801 + (i >> 1) % 2), T - 80000 + (first + i) * 20,
    i % 5 === 4 ? `Noted, line ${i + 1}` : `${top}번 주제, ${i + 1}번째 의견이에요. 다들 어떻게 생각하세요?`,
    {message: {replyInfo: {type: 'message', replyToMsgId: top, replyToTopId: top, isForumTopic: true}}}
  ))]));
  const forumStore = () => {
    const list = Object.values(topics).flat();
    const thread = (threadId, ids) => ({
      localState: {lastViewportIds: ids.slice(-60), listedIds: ids},
      threadInfo: {isCommentsInfo: false, chatId: FORUM, threadId, lastMessageId: ids.at(-1), messagesCount: ids.length},
      readState: {unreadCount: 0, lastReadInboxMessageId: ids.at(-1), lastReadOutboxMessageId: ids.at(-1)}
    });
    return {
      byId: Object.fromEntries(list.map((m) => [m.id, m])), ephemeralById: {}, anchoredById: {},
      threadsById: Object.fromEntries([['-1', list], ...Object.entries(topics)].map(([top, own]) => [top, thread(Number(top), own.map((m) => m.id))]))
    };
  };
  const topicsInfo = {
    totalCount: 2, listedTopicIds: Object.keys(topics).map(Number),
    topicsById: Object.fromEntries(Object.entries(topics).map(([top, own]) => [top, {
      id: Number(top), title: `Topic ${top}`, date: T - 90000, iconColor: 7322096, fromId: '801', isOwner: false, lastMessageId: own.at(-1).id, notifySettings: {}, unreadCount: 0
    }]))
  };
  const user = (id, firstName, extra = {}) => ({id, isMin: false, type: 'userTypeRegular', firstName, phoneNumber: '', accessHash: '1', ...extra});
  const privateChat = (id, title) => ({id, type: 'chatTypePrivate', title, accessHash: '1', isListed: true});
  // 和真实用户一样，切换对话时有动画
  base.sharedState.settings.performance.pageTransitions = true;
  return JSON.stringify({
    ...base,
    currentUserId: '1',
    users: {...base.users, byId: {
      1: user('1', 'Me', {isSelf: true}), 777: user('777', 'Jisoo'), 778: user('778', 'Minji'), 801: user('801', 'Haruto'), 802: user('802', '민재'), 777000: user('777000', 'Telegram')
    }},
    chats: {
      ...base.chats, listIds: {active: [...Object.keys(lists), FORUM]}, totalCount: {all: 3},
      lastMessageIds: {all: Object.fromEntries([...Object.entries(lists), [FORUM, topics[12]]].map(([id, list]) => [id, list.at(-1).id]))},
      topicsInfoById: {[FORUM]: topicsInfo},
      byId: {
        1: privateChat('1', 'Me'), 777: privateChat('777', 'Jisoo'), 778: privateChat('778', 'Minji'), 777000: privateChat('777000', 'Telegram'),
        '-5000': {id: '-5000', type: 'chatTypeBasicGroup', title: 'Project', isListed: true, membersCount: 3},
        '-1000000006000': {
          id: '-1000000006000', type: 'chatTypeChannel', title: 'News', accessHash: '1', isListed: true, membersCount: 30,
          areSignaturesShown: true, areProfilesShown: true
        },
        [FORUM]: {id: FORUM, type: 'chatTypeSuperGroup', title: 'Forum', accessHash: '1', isListed: true, membersCount: 30, isForum: true}
      }
    },
    messages: {...base.messages, byChatId: {...Object.fromEntries(Object.entries(lists).map(([id, list]) => [id, store(id, list)])), [FORUM]: forumStore()}}
  });
}
