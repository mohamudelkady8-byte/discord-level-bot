import { AttachmentBuilder } from 'discord.js';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import {
  formatStudyTime,
  getMember,
  getRank,
  getStreak,
  levelOf,
  roundedRect
} from './helpers.js';

// ---------------------------------------------------------------------
// كارت البروفايل
// ---------------------------------------------------------------------
async function createRankCard({
  streak,
  displayName,
  avatarURL,
  member,
  level,
  rank,
  total,
  into,
  needed
}) {
  const canvas = createCanvas(1100, 430);
  const ctx = canvas.getContext('2d');

  const background = ctx.createLinearGradient(0, 0, 1100, 430);
  background.addColorStop(0, '#0b1224');
  background.addColorStop(0.52, '#172554');
  background.addColorStop(1, '#241044');

  ctx.fillStyle = background;
  roundedRect(ctx, 0, 0, 1100, 430, 34);
  ctx.fill();

  ctx.strokeStyle = '#6478e8';
  ctx.lineWidth = 3;
  roundedRect(ctx, 3, 3, 1094, 424, 31);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#aab8ff';
  ctx.font = 'bold 25px sans-serif';
  ctx.fillText('FOCUS AND PLAY • MEMBER PROFILE', 58, 58);

  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  roundedRect(ctx, 45, 85, 1010, 285, 26);
  ctx.fill();

  try {
    const avatar = await loadImage(avatarURL);

    ctx.save();
    ctx.beginPath();
    ctx.arc(160, 210, 88, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avatar, 72, 122, 176, 176);
    ctx.restore();

    ctx.strokeStyle = '#8b9cff';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(160, 210, 92, 0, Math.PI * 2);
    ctx.stroke();
  } catch {
    ctx.fillStyle = '#596baf';
    ctx.beginPath();
    ctx.arc(160, 210, 88, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText(String(displayName).slice(0, 20), 300, 175);

  ctx.fillStyle = '#aab8ff';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(`LEVEL ${level}`, 302, 220);

  if (streak > 0) {
    ctx.fillStyle = '#ffb347';
    ctx.fillText(`STREAK ${streak} DAY${streak === 1 ? '' : 'S'}`, 540, 220);
  }

  ctx.fillStyle = '#30396c';
  roundedRect(ctx, 850, 125, 155, 112, 22);
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 45px sans-serif';
  ctx.fillText(`#${rank || '-'}`, 927, 178);

  ctx.fillStyle = '#b7c4ff';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('RANK', 927, 205);

  ctx.font = '15px sans-serif';
  ctx.fillText(`of ${total}`, 927, 226);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#b7c4ff';
  ctx.font = 'bold 19px sans-serif';
  ctx.fillText('TOTAL XP', 305, 285);
  ctx.fillText('MESSAGES', 520, 285);
  ctx.fillText('STUDY TIME', 735, 285);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 31px sans-serif';
  ctx.fillText(String(member.xp ?? 0), 305, 326);
  ctx.fillText(String(member.messages ?? 0), 520, 326);

  ctx.font = 'bold 23px sans-serif';
  ctx.fillText(formatStudyTime(member.studyMs), 735, 326);

  const progress = Math.max(0, Math.min(1, into / Math.max(1, needed)));

  ctx.fillStyle = '#b7c4ff';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('PROGRESS TO NEXT LEVEL', 305, 365);

  ctx.fillStyle = '#303b69';
  roundedRect(ctx, 555, 350, 450, 17, 9);
  ctx.fill();

  if (progress > 0) {
    const bar = ctx.createLinearGradient(555, 0, 1005, 0);
    bar.addColorStop(0, '#6e8cff');
    bar.addColorStop(1, '#bd83ff');

    ctx.fillStyle = bar;
    roundedRect(ctx, 555, 350, Math.max(17, 450 * progress), 17, 9);
    ctx.fill();
  }

  ctx.fillStyle = '#ffffff';
  ctx.font = '16px sans-serif';
  ctx.fillText(`${into} / ${needed} XP`, 555, 397);

  return new AttachmentBuilder(
    await canvas.encode('png'),
    { name: 'focus-and-play-profile.png' }
  );
}

export async function buildProfile(settings, user, guildMember) {
  const member = getMember(settings, user.id);
  const { level, into, needed } = levelOf(member.xp);
  const { rank, total } = getRank(settings, user.id);

  const displayName =
    guildMember?.displayName ?? user.globalName ?? user.username;

  const avatarURL = (guildMember ?? user).displayAvatarURL({
    extension: 'png',
    size: 256
  });

  const { streak, best } = getStreak(member);

  const card = await createRankCard({
    streak,
    displayName,
    avatarURL,
    member,
    level,
    rank,
    total,
    into,
    needed
  });

  return {
    content:
      `📚 **وقت المذاكرة:** ${formatStudyTime(member.studyMs)}\n` +
      `🔥 **الستريك:** ${streak} يوم (أعلى ستريك: ${best})\n` +
      `🎯 **عدد الجلسات:** ${member.studySessions ?? 0}`,
    files: [card]
  };
}
