import QRCode from 'qrcode';

export function inviteImage(link) {
  return QRCode.toDataURL(link, {width: 192, margin: 4});
}
