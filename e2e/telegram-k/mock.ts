/* 测试专用：代替真实服务器回答 invokeApi。只存在于本机的源码副本里。 */
type Any = any;
const now = Math.floor(Date.now() / 1000);
const ME = 1;
const text = (message: string, entities?: Any[]) => ({message, ...(entities && {entities})});

const styled = (body: string, parts: [string, string, Any?][]) => text(body, parts.map(([_, part, extra]) => ({_, offset: body.indexOf(part), length: part.length, ...extra})));
const photo = (id: number) => ({_: 'messageMediaPhoto', pFlags: {}, photo: {_: 'photo', pFlags: {}, id: String(9000 + id), access_hash: '1', file_reference: [1], date: now, dc_id: 2,
  sizes: [{_: 'photoSize', type: 'x', w: 800, h: 600, size: 1000}]}});
const file = (id: number, name: string) => ({_: 'messageMediaDocument', pFlags: {}, document: {_: 'document', pFlags: {}, id: String(9500 + id), access_hash: '1', file_reference: [1], date: now,
  mime_type: 'application/pdf', size: 48213, dc_id: 2, attributes: [{_: 'documentAttributeFilename', file_name: name}]}});
const page = {_: 'messageMediaWebPage', pFlags: {}, webpage: {_: 'webPage', pFlags: {}, id: '9900', url: 'https://example.com/news', display_url: 'example.com/news', hash: 1, type: 'article',
  site_name: 'Example', title: '오늘의 뉴스', description: '기사 설명입니다'}};

const users: Record<number, Any> = {
  1: {_: 'user', pFlags: {self: true}, id: 1, access_hash: '1', first_name: 'Me'},
  777: {_: 'user', pFlags: {contact: true}, id: 777, access_hash: '1', first_name: 'Jisoo', status: {_: 'userStatusRecently', pFlags: {}}},
  778: {_: 'user', pFlags: {contact: true}, id: 778, access_hash: '1', first_name: 'Media'},
  777000: {_: 'user', pFlags: {verified: true, support: true}, id: 777000, access_hash: '1', first_name: 'Telegram'},
  801: {_: 'user', pFlags: {}, id: 801, access_hash: '1', first_name: 'Haruto'},
  802: {_: 'user', pFlags: {}, id: 802, access_hash: '1', first_name: '민재'},
  803: {_: 'user', pFlags: {contact: true}, id: 803, access_hash: '1', first_name: 'Lists'}
};
/** 带话题的群；由普通群 OLD 升级来的超级群；频道，和放它的评论的群。 */
const FORUM = 7000, TEAM = 8000, OLD = 6000, NEWS = 9000, COMMENTS = 9100;
const chats: Record<number, Any> = {
  5000: {_: 'chat', pFlags: {}, id: 5000, title: 'Project', photo: {_: 'chatPhotoEmpty'}, participants_count: 3, date: now, version: 1,
    default_banned_rights: {_: 'chatBannedRights', pFlags: {}, until_date: 2147483647}},
  [FORUM]: {_: 'channel', pFlags: {megagroup: true, forum: true}, id: FORUM, access_hash: '1', title: 'Forum', photo: {_: 'chatPhotoEmpty'}, date: now, participants_count: 3,
    default_banned_rights: {_: 'chatBannedRights', pFlags: {}, until_date: 2147483647}},
  [TEAM]: {_: 'channel', pFlags: {megagroup: true}, id: TEAM, access_hash: '1', title: 'Team', photo: {_: 'chatPhotoEmpty'}, date: now, participants_count: 3,
    default_banned_rights: {_: 'chatBannedRights', pFlags: {}, until_date: 2147483647}},
  [OLD]: {_: 'chat', pFlags: {deactivated: true}, id: OLD, title: 'Team', photo: {_: 'chatPhotoEmpty'}, participants_count: 0, date: now, version: 2,
    migrated_to: {_: 'inputChannel', channel_id: TEAM, access_hash: '1'}, default_banned_rights: {_: 'chatBannedRights', pFlags: {}, until_date: 2147483647}},
  [NEWS]: {_: 'channel', pFlags: {broadcast: true, has_link: true}, id: NEWS, access_hash: '1', title: 'News', photo: {_: 'chatPhotoEmpty'}, date: now, participants_count: 3},
  [COMMENTS]: {_: 'channel', pFlags: {megagroup: true, has_link: true}, id: COMMENTS, access_hash: '1', title: 'News chat', photo: {_: 'chatPhotoEmpty'}, date: now, participants_count: 3,
    default_banned_rights: {_: 'chatBannedRights', pFlags: {}, until_date: 2147483647}}
};
const isChannel = (id: number) => [FORUM, TEAM, NEWS, COMMENTS].includes(-id);
const peerOf = (id: number) => isChannel(id) ? {_: 'peerChannel', channel_id: -id} : id < 0 ? {_: 'peerChat', chat_id: -id} : {_: 'peerUser', user_id: id};
const message = (peer: number, id: number, from: number, date: number, body: Any): Any => ({
  _: 'message', pFlags: from === ME ? {out: true} : {}, id, peer_id: peerOf(peer), date, ...body,
  ...((peer < 0 || from === ME) && {from_id: peerOf(from)})
});

const T = now - 7200;
const long = Array.from({length: 60}, (_, i) => message(777, 1 + i, i % 4 === 3 ? ME : 777, T - 90000 + i * 200,
  text(i % 4 === 3 ? `Noted, item ${i + 1}` : `${i + 1}번째 샘플은 지난주에 보냈어요. 확인 부탁드려요!`)));
/** 一段普通的聊天，编号从 first 开始。 */
const talk = (peer: number, first: number, count: number, start: number, body: (i: number) => Any): Any[] => Array.from({length: count}, (_, i) =>
  i % 5 === 4 ? message(peer, first + i, ME, start + i * 60, text(`Noted, line ${i + 1}`)) : message(peer, first + i, peer < 0 ? 801 + (i >> 1) % 2 : peer, start + i * 60, body(i)));
const TAG = '#견적';
const tagged = (body: string) => styled(`${TAG} ${body}`, [['messageEntityHashtag', TAG]]);
/** 话题编号 → 里面的消息。 */
const topics: Record<number, Any[]> = Object.fromEntries([[11, 2001, 70], [12, 2101, 40]].map(([top, first, count]) => [top, [
  {_: 'messageService', pFlags: {}, id: top, peer_id: peerOf(-FORUM), from_id: peerOf(801), date: T - 80000, action: {_: 'messageActionTopicCreate', pFlags: {}, title: `Topic ${top}`, icon_color: 7322096}},
  ...talk(-FORUM, first, count, T - 60000 + first, (i) => i === count - 3 ? tagged(`${top}번 주제의 견적이에요`) : text(`${top}번 주제, ${i + 1}번째 의견이에요. 다들 어떻게 생각하세요?`))
  .map((m) => ({...m, reply_to: {_: 'messageReplyHeader', pFlags: {forum_topic: true}, reply_to_msg_id: top}}))
]]));
const PINNED = [1011, 1036, 1061, 1078];
const history: Record<number, Any[]> = {
  777: [
    ...long,
    message(777, 101, ME, T, text('Hi Jisoo, did you get the samples?')),
    message(777, 102, 777, T + 60, text('네 어제 받았어요! 근데 하나가 좀 깨져 있더라고요 ㅠㅠ')),
    message(777, 103, 777, T + 70, text('사진 보내드릴게요')),
    message(777, 104, ME, T + 200, text('Sorry about that. Which one is broken?')),
    message(777, 105, 777, T + 260, {...text('파란색이요. 교환 가능할까요?'), reply_to: {_: 'messageReplyHeader', pFlags: {}, reply_to_msg_id: 104}}),
    message(777, 106, 777, T + 300, styled('혹시 이 링크 맞나요? https://example.com/item/42 그리고 @seller_kim 한테도 물어봤는데 코드는 AB-1029 래요. 비밀인데 할인 돼요', [
      ['messageEntityUrl', 'https://example.com/item/42'], ['messageEntityMention', '@seller_kim'], ['messageEntityCode', 'AB-1029'],
      ['messageEntitySpoiler', '비밀인데'], ['messageEntityBold', '할인']])),
    message(777, 107, 777, T + 310, text('첫 번째 줄이에요\n두 번째 줄\n\n마지막 줄입니다')),
    message(777, 108, 777, T + 320, text('ok thanks!')),
    message(777, 109, 777, T + 330, text('ㅋㅋㅋㅋ')),
    message(777, 110, 777, T + 340, text('👍')),
    message(777, 111, 777, T + 350, {...text('수정된 메시지예요'), edit_date: T + 400}),
    message(777, 112, 777, T + 360, text('이거 돌려보세요\nconsole.log("안녕")\n그럼 돼요', [{_: 'messageEntityPre', offset: 9, length: 17, language: 'JavaScript'}])),
    message(777, 114, 777, T + 400, {...text('그럼 내일 3시에 봬요'), reactions: {_: 'messageReactions', pFlags: {can_see_list: true},
      results: [{_: 'reactionCount', reaction: {_: 'reactionEmoji', emoticon: '👍'}, count: 1}], recent_reactions: []}})
  ],
  778: [
    message(778, 301, 778, T, {...text('사진 먼저 보내드려요. 색상이 조금 다르게 나왔어요.'), media: photo(1)}),
    message(778, 302, 778, T + 60, {...text('견적서 첨부했습니다. 확인 부탁드려요'), media: file(2, '견적서.pdf')}),
    message(778, 303, 778, T + 120, {...text('앨범 설명이에요'), media: photo(3), grouped_id: '77'}),
    message(778, 304, 778, T + 120, {...text(''), media: photo(4), grouped_id: '77'}),
    message(778, 305, 778, T + 180, {...text('첫 번째 파일'), media: file(5, 'a.pdf'), grouped_id: '78'}),
    message(778, 306, 778, T + 180, {...text('두 번째 파일'), media: file(6, 'b.pdf'), grouped_id: '78'}),
    message(778, 307, 778, T + 240, {...text('이 기사 보셨어요? https://example.com/news', [{_: 'messageEntityUrl', offset: 11, length: 24}]), media: page}),
    message(778, 308, 778, T + 300, {...text('전달된 메시지입니다'), fwd_from: {_: 'messageFwdHeader', pFlags: {}, from_name: 'Someone', date: T}})
  ],
  777000: [message(777000, 401, 777000, T, text('Login code: 12345. 로그인 코드를 다른 사람에게 알려주지 마세요!')),
    message(777000, 402, 777000, T + 10, tagged('Login code: 54321. 이 코드를 알려주지 마세요!'))],
  803: talk(803, 1001, 80, T - 4500, (i) => i === 77 ? tagged('보내드렸어요. 확인 부탁드려요') : text(`${i + 1}번 상자는 어제 창고에서 나갔어요. 도착하면 알려 주세요!`))
  .map((m) => PINNED.includes(m.id) ? {...m, pFlags: {...m.pFlags, pinned: true}} : m),
  [-FORUM]: Object.values(topics).flat().sort((a, b) => a.id - b.id),
  [-OLD]: [...talk(-OLD, 3001, 60, T - 40000, (i) => text(`${i + 1}번째 회의록이에요. 빠진 내용이 있으면 알려 주세요!`)),
    {_: 'messageService', pFlags: {}, id: 3100, peer_id: peerOf(-OLD), from_id: peerOf(801), date: T - 36000, action: {_: 'messageActionChatMigrateTo', channel_id: TEAM}}],
  [-TEAM]: [{_: 'messageService', pFlags: {}, id: 1, peer_id: peerOf(-TEAM), from_id: peerOf(-TEAM), date: T - 36000, action: {_: 'messageActionChannelMigrateFrom', title: 'Team', chat_id: OLD}},
    ...talk(-TEAM, 2, 30, T - 30000, (i) => text(`${i + 1}번째 공지예요. 확인하시면 답장 부탁드려요!`))],
  // 每个帖子在评论群里有一份副本，编号加 100，评论都是对它的回复
  [-NEWS]: [1, 2].map((id) => ({...message(-NEWS, id, -NEWS, T - 50000 + id, id === 2 ? tagged('채널 소식입니다. 많은 관심 부탁드려요') : text('채널 소식입니다. 많은 관심 부탁드려요')), pFlags: {post: true}, views: 10, forwards: 0,
    replies: {_: 'messageReplies', pFlags: {comments: true}, replies: 5, replies_pts: 1, channel_id: COMMENTS, max_id: id * 1000 + 5, read_max_id: id * 1000 + 5}})),
  [-COMMENTS]: [1, 2].flatMap((id) => [
    {...message(-COMMENTS, 100 + id, -NEWS, T - 50000 + id, text('채널 소식입니다. 많은 관심 부탁드려요')),
      fwd_from: {_: 'messageFwdHeader', pFlags: {imported: false}, date: T - 50000 + id, from_id: peerOf(-NEWS), channel_post: id, saved_from_peer: peerOf(-NEWS), saved_from_msg_id: id}},
    ...talk(-COMMENTS, id * 1000 + 1, 5, T - 40000 + id * 1000, (i) => text(`${id}번째 소식의 ${i + 1}번째 댓글이에요. 정말 기대돼요!`))
    .map((m) => ({...m, reply_to: {_: 'messageReplyHeader', pFlags: {}, reply_to_msg_id: 100 + id}}))]),
  [-5000]: [
    message(-5000, 201, 801, T, text('明日の打ち合わせ、何時からでしたっけ？')),
    message(-5000, 202, 801, T + 10, text('了解です')),
    message(-5000, 203, 802, T + 60, text('저는 2시로 알고 있어요')),
    message(-5000, 204, ME, T + 100, text('Yes, 2pm. I will send the link.')),
    message(-5000, 205, 801, T + 330, text('大丈夫')),
    message(-5000, 206, 802, T + 340, {...text('넵 감사합니다~'), reply_to: {_: 'messageReplyHeader', pFlags: {}, reply_to_msg_id: 204}})
  ]
};

const state = {pts: 100, qts: 0, seq: 0};
const all = () => ({users: Object.values(users), chats: Object.values(chats)});
const idOf = (peer: Any): number => !peer ? 0 : peer._ === 'inputPeerSelf' ? ME : peer.user_id ? +peer.user_id : -(peer.chat_id ?? peer.channel_id ?? 0);
const notify = {_: 'peerNotifySettings', pFlags: {}};
const dialog = (peer: number) => {
  const top = history[peer].at(-1).id;
  return {_: 'dialog', pFlags: {}, peer: peerOf(peer), top_message: top, read_inbox_max_id: top, read_outbox_max_id: top,
    unread_count: 0, unread_mentions_count: 0, unread_reactions_count: 0, unread_poll_votes_count: 0, notify_settings: notify, ...(isChannel(peer) && {pts: 1})};
};
const dialogs = (peers: number[]) => ({dialogs: peers.map(dialog), messages: peers.map((p) => history[p].at(-1)), ...all()});

/** 从新到旧取一页。 */
const slice = (list: Any[], {offset_id = 0, add_offset = 0, limit = 20}: Any, kind = 'messagesSlice') => {
  const newest = [...list].reverse();
  let start = offset_id ? newest.findIndex((m) => m.id < offset_id) : 0;
  if(start < 0) start = newest.length;
  start = Math.max(0, start + add_offset);
  return {_: `messages.${kind}`, pFlags: {}, ...(kind === 'channelMessages' && {pts: 1}), count: list.length, messages: newest.slice(start, start + limit), topics: [], ...all()};
};
const kindOf = (peer: Any) => isChannel(idOf(peer)) ? 'channelMessages' : 'messagesSlice';
const forumTopics = (ids: number[]) => ({_: 'messages.forumTopics', pFlags: {}, count: ids.length, pts: 1, messages: ids.map((id) => topics[id].at(-1)), ...all(), topics: ids.map((id) => {
  const top = topics[id].at(-1).id;
  return {_: 'forumTopic', pFlags: {}, id, date: T - 80000, peer: peerOf(-FORUM), title: `Topic ${id}`, icon_color: 7322096, top_message: top, read_inbox_max_id: top, read_outbox_max_id: top,
    unread_count: 0, unread_mentions_count: 0, unread_reactions_count: 0, unread_poll_votes_count: 0, from_id: peerOf(801), notify_settings: notify};
})});

const channel = new BroadcastChannel('tg-mock');
let processor: ((u: Any) => void) | undefined;
/** 哪些请求要等多少毫秒才回应，模拟网速慢。 */
let delays: Record<string, number> = {};
const push = (updates: Any[]) => processor?.({_: 'updates', updates, ...all(), date: Math.floor(Date.now() / 1000), seq: 0});

const answers: Record<string, (params: Any) => Any> = {
  'help.getConfig': () => ({_: 'config', pFlags: {}, date: now, expires: now + 86400, test_mode: false, this_dc: 2, dc_options: [], dc_txt_domain_name: '',
    chat_size_max: 200, megagroup_size_max: 200000, forwarded_count_max: 100, online_update_period_ms: 210000, offline_blur_timeout_ms: 5000,
    offline_idle_timeout_ms: 30000, online_cloud_timeout_ms: 300000, notify_cloud_delay_ms: 30000, notify_default_delay_ms: 1500, push_chat_period_ms: 60000,
    push_chat_limit: 2, edit_time_limit: 172800, revoke_time_limit: 2147483647, revoke_pm_time_limit: 2147483647, rating_e_decay: 2419200, stickers_recent_limit: 200,
    channels_read_media_period: 604800, call_receive_timeout_ms: 20000, call_ring_timeout_ms: 90000, call_connect_timeout_ms: 30000, call_packet_timeout_ms: 10000,
    me_url_prefix: 'https://t.me/', caption_length_max: 1024, message_length_max: 4096, webfile_dc_id: 4}),
  'updates.getState': () => ({_: 'updates.state', ...state, date: now, unread_count: 0}),
  'updates.getDifference': () => ({_: 'updates.differenceEmpty', date: now, seq: 0}),
  'users.getUsers': ({id}) => id.map((u: Any) => users[u._ === 'inputUserSelf' ? ME : +u.user_id]),
  'users.getFullUser': ({id}) => ({_: 'users.userFull', full_user: {_: 'userFull', pFlags: {}, id: id._ === 'inputUserSelf' ? ME : +id.user_id,
    settings: {_: 'peerSettings', pFlags: {}}, notify_settings: notify, common_chats_count: 0, ...(+id.user_id === 803 && {pinned_msg_id: PINNED.at(-1)})}, ...all()}),
  'messages.getDialogs': ({folder_id, offset_id}) => ({_: 'messages.dialogs', ...(folder_id || offset_id ? dialogs([]) : dialogs([777, -5000, 778, 777000, 803, -FORUM, -TEAM, -NEWS]))}),
  'messages.getPinnedDialogs': () => ({_: 'messages.peerDialogs', ...dialogs([]), state: {_: 'updates.state', ...state, date: now, unread_count: 0}}),
  'messages.getPeerDialogs': ({peers}) => ({_: 'messages.peerDialogs', ...dialogs(peers.map((p: Any) => idOf(p.peer)).filter((p: number) => history[p])),
    state: {_: 'updates.state', ...state, date: now, unread_count: 0}}),
  'messages.getDialogFilters': () => ({_: 'messages.dialogFilters', pFlags: {}, filters: [{_: 'dialogFilterDefault'}]}),
  'messages.getHistory': (params) => slice(history[idOf(params.peer)] ?? [], params, kindOf(params.peer)),
  'messages.getReplies': (params) => slice(topics[params.msg_id] ?? history[idOf(params.peer)].filter((m) => m.reply_to?.reply_to_msg_id === params.msg_id), params, 'channelMessages'),
  'messages.getDiscussionMessage': ({msg_id}) => ({_: 'messages.discussionMessage', messages: [history[-COMMENTS].find((m) => m.id === 100 + msg_id)], max_id: msg_id * 1000 + 5,
    read_inbox_max_id: msg_id * 1000 + 5, read_outbox_max_id: msg_id * 1000 + 5, unread_count: 0, ...all()}),
  'messages.search': (params) => {
    const list = history[idOf(params.peer)] ?? [], pinned = params.filter?._ === 'inputMessagesFilterPinned';
    return slice(pinned ? list.filter((m) => m.pFlags.pinned) : params.q ? list.filter((m) => m.message?.includes(params.q)) : [], params, kindOf(params.peer));
  },
  'messages.getSearchCounters': ({peer, filters}) => filters.map((filter: Any) => ({_: 'messages.searchCounter', pFlags: {}, filter,
    count: filter._ === 'inputMessagesFilterPinned' ? (history[idOf(peer)] ?? []).filter((m) => m.pFlags.pinned).length : 0})),
  'messages.searchGlobal': ({q, offset_id}) => slice(offset_id ? [] : Object.values(history).flat().filter((m) => q && m.message?.includes(q)).sort((a, b) => a.date - b.date), {}),
  'channels.searchPosts': ({hashtag}) => slice(history[-NEWS].filter((m) => m.message.includes(`#${hashtag}`)), {}),
  'stories.searchPosts': () => ({_: 'stories.foundStories', pFlags: {}, count: 0, stories: [], chats: [], users: []}),
  'messages.getForumTopics': ({offset_topic}) => forumTopics(offset_topic ? [] : Object.keys(topics).map(Number)),
  'messages.getForumTopicsByID': ({topics: ids}) => forumTopics(ids),
  'channels.getMessages': ({id, channel}) => ({_: 'messages.channelMessages', pFlags: {}, pts: 1, count: id.length, messages: id.map((i: Any) => history[idOf(channel)].find((m) => m.id === i.id)).filter(Boolean), topics: [], ...all()}),
  'channels.getFullChannel': ({channel}) => ({_: 'messages.chatFull', full_chat: {_: 'channelFull', pFlags: {can_view_participants: true}, id: +channel.channel_id, about: '', participants_count: 3, read_inbox_max_id: 9999,
    read_outbox_max_id: 9999, unread_count: 0, chat_photo: {_: 'photoEmpty', id: '0'}, notify_settings: notify, bot_info: [], pts: 1,
    ...(+channel.channel_id === TEAM && {migrated_from_chat_id: OLD, migrated_from_max_id: 3100})}, ...all()}),
  'channels.getParticipants': () => ({_: 'channels.channelParticipants', count: 0, participants: [], ...all()}),
  'channels.readHistory': () => true,
  'messages.readDiscussion': () => true,
  'updates.getChannelDifference': () => ({_: 'updates.channelDifferenceEmpty', pFlags: {final: true}, pts: 1, timeout: 60}),
  'messages.getMessages': ({id}) => ({_: 'messages.messages', messages: id.map((i: Any) => Object.values(history).flat().find((m) => m.id === i.id)).filter(Boolean), topics: [], ...all()}),
  'messages.getFullChat': ({chat_id}) => ({_: 'messages.chatFull', full_chat: {_: 'chatFull', pFlags: {}, id: +chat_id, about: '', notify_settings: notify,
    participants: {_: 'chatParticipants', chat_id: +chat_id, version: 1, participants: [1, 801, 802].map((user_id) => ({_: 'chatParticipant', user_id, inviter_id: 1, date: now}))}}, ...all()}),
  'messages.getPeerSettings': () => ({_: 'messages.peerSettings', settings: {_: 'peerSettings', pFlags: {}}, ...all()}),
  'messages.readHistory': () => ({_: 'messages.affectedMessages', pts: state.pts, pts_count: 0}),
  'messages.setTyping': () => true,
  'messages.receivedMessages': () => [],
  'help.getAppConfig': () => ({_: 'help.appConfig', hash: 1, config: {}}),
  'messages.getSavedReactionTags': () => ({_: 'messages.savedReactionTags', tags: [], hash: 0}),
  'account.getContentSettings': () => ({_: 'account.contentSettings', pFlags: {}}),
  'account.getGlobalPrivacySettings': () => ({_: 'globalPrivacySettings', pFlags: {}}),
  'messages.getAttachMenuBots': () => ({_: 'attachMenuBots', hash: 0, bots: [], users: []}),
  'account.getThemes': () => ({_: 'account.themes', hash: 0, themes: []}),
  'account.getAuthorizations': () => ({_: 'account.authorizations', authorization_ttl_days: 180, authorizations: []}),
  'communities.getJoinedCommunities': () => ({_: 'messages.chats', chats: []}),
  'messages.getFavedStickers': () => ({_: 'messages.favedStickers', hash: 0, packs: [], stickers: []}),
  'messages.getSavedGifs': () => ({_: 'messages.savedGifs', hash: 0, gifs: []}),
  'langpack.getLanguage': () => ({_: 'langPackLanguage', pFlags: {official: true}, name: 'English', native_name: 'English', lang_code: 'en', plural_code: 'en', strings_count: 0, translated_count: 0, translations_url: ''}),
  'langpack.getDifference': () => ({_: 'langPackDifference', lang_code: 'en', from_version: 0, version: 1, strings: []}),
  'langpack.getLangPack': () => ({_: 'langPackDifference', lang_code: 'en', from_version: 0, version: 1, strings: []}),
  'stories.getAllStories': () => ({_: 'stories.allStories', pFlags: {}, count: 0, state: '', peer_stories: [], chats: [], users: [], stealth_mode: {_: 'storiesStealthMode', pFlags: {}}}),
  'payments.getStarsStatus': () => ({_: 'payments.starsStatus', balance: {_: 'starsAmount', amount: 0, nanos: 0}, chats: [], users: []}),
  'help.getPeerColors': () => ({_: 'help.peerColors', hash: 0, colors: []}),
  'help.getPeerProfileColors': () => ({_: 'help.peerColors', hash: 0, colors: []}),
  'contacts.getTopPeers': () => ({_: 'contacts.topPeersDisabled'}),
  'messages.getSavedDialogs': () => ({_: 'messages.savedDialogs', dialogs: [], messages: [], chats: [], users: []}),
  'messages.getAllDrafts': () => ({_: 'updates', updates: [], users: [], chats: [], date: now, seq: 0}),
  'help.getPromoData': () => ({_: 'help.promoDataEmpty', expires: now + 86400}),
  'contacts.getBirthdays': () => ({_: 'contacts.contactBirthdays', contacts: [], users: []}),
  'contacts.getContacts': () => ({_: 'contacts.contacts', contacts: [], saved_count: 0, users: []}),
  'messages.getFeaturedStickers': () => ({_: 'messages.featuredStickers', pFlags: {}, hash: 0, count: 0, sets: [], unread: []}),
  'messages.getStickers': () => ({_: 'messages.stickers', hash: 0, stickers: []}),
  'messages.getAvailableReactions': () => ({_: 'messages.availableReactions', hash: 0, reactions: []}),
  'messages.getAvailableEffects': () => ({_: 'messages.availableEffects', hash: 0, effects: [], documents: []}),
  'messages.getTopReactions': () => ({_: 'messages.reactions', hash: 0, reactions: []}),
  'messages.getRecentReactions': () => ({_: 'messages.reactions', hash: 0, reactions: []}),
  'account.updateStatus': () => true,
  'account.getNotifySettings': () => notify,
  'messages.sendMessage': ({message: body, random_id, peer}) => {
    channel.postMessage({sent: body});
    const id = Math.max(...history[idOf(peer)].map((m) => m.id)) + 1;
    const m = message(idOf(peer), id, ME, Math.floor(Date.now() / 1000), text(body));
    history[idOf(peer)].push(m);
    return {_: 'updates', updates: [{_: 'updateMessageID', id, random_id}, {_: 'updateNewMessage', message: m, pts: ++state.pts, pts_count: 1}], ...all(), date: m.date, seq: 0};
  }
};

channel.onmessage = ({data}) => {
  if(data.delays) return void (delays = data.delays);
  const {peer, from, add, edit, remove, react} = data;
  const list = history[peer];
  if(add) {
    const id = Math.max(...list.map((m) => m.id)) + 1;
    const m = message(peer, id, from ?? peer, Math.floor(Date.now() / 1000), text(add));
    list.push(m);
    push([{_: 'updateNewMessage', message: m, pts: ++state.pts, pts_count: 1}]);
  } else if(edit) {
    const m = list.find((x) => x.id === edit.id);
    const next = {...m, message: edit.text, entities: undefined, edit_date: Math.floor(Date.now() / 1000)};
    list[list.indexOf(m)] = next;
    push([{_: 'updateEditMessage', message: next, pts: ++state.pts, pts_count: 1}]);
  } else if(remove) {
    history[peer] = list.filter((m) => m.id !== remove);
    push([{_: 'updateDeleteMessages', messages: [remove], pts: ++state.pts, pts_count: 1}]);
  } else if(react) {
    push([{_: 'updateMessageReactions', peer: peerOf(peer), msg_id: react, reactions: {_: 'messageReactions', pFlags: {can_see_list: true},
      results: [{_: 'reactionCount', reaction: {_: 'reactionEmoji', emoticon: '❤'}, count: 1}], recent_reactions: []}}]);
  }
};

export function mockInvoke(manager: Any, method: string, params: Any): Promise<Any> {
  processor = (u) => manager.networkerFactory.updatesProcessor?.(u);
  const answer = answers[method];
  if(answer) return Promise.resolve(delays[method] && new Promise((r) => setTimeout(r, delays[method]))).then(() => structuredClone(answer(params)));
  channel.postMessage({unhandled: method});
  return Promise.reject({_: 'error', code: 400, type: 'MOCKED', handled: true});
}
