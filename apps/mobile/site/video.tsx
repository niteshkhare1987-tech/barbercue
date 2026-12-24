import { Children, isValidElement, useEffect, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { Image, Platform, View } from 'react-native';
import { hasExpoNativeModule } from '../lib/native-availability';
import { assetFor } from './assets';
import type { Node } from './css';
import { watchView } from './browser';
import { makeEvent, type Facade } from './dom';

type Style = Record<string, unknown>;
type Props = Record<string, unknown> & { children?: ReactNode };
type Player = { loop: boolean; muted: boolean; play: () => void; pause: () => void; replaceAsync?: (s: string) => Promise<void>; currentTime: number; addListener: (name: string, fn: (e: never) => void) => { remove: () => void } };

function load(): { useVideoPlayer: (source: string | null, setup: (p: Player) => void) => Player; VideoView: ComponentType<Record<string, unknown>> } | null {
  if (Platform.OS !== 'web' && !hasExpoNativeModule('ExpoVideo')) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-video');
  } catch {
    return null;
  }
}
const video = load();

/** <video>: the phone's own player, or its poster picture where the app has none. */
export function VideoBox({ node, style, p, facade }: { node: Node; style: Style; p: Props; facade: Facade | null }) {
  let src = typeof p.src === 'string' ? p.src : '';
  Children.forEach(p.children, (c) => { if (!src && isValidElement(c)) src = String((c as ReactElement<{ p?: { src?: string } }>).props.p?.src ?? ''); });
  const s: Style = { ...style };
  if (node.css.width === '100%' && node.css.height === '100%' && s.position !== 'absolute' && node.parent && (node.parent.css['aspect-ratio'] || node.parent.css.height)) {
    delete s.width; delete s.height;
    Object.assign(s, { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 });
  }
  if (s.height === undefined && s.aspectRatio === undefined && s.position !== 'absolute') s.aspectRatio = 16 / 9;
  const poster = typeof p.poster === 'string' ? <Image source={assetFor(p.poster)} resizeMode="cover" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} /> : null;
  if (!video || !src || (p.preload === 'none' && !p.controls)) return <View style={s}>{poster}</View>;
  return <View ref={(v) => { if (facade) facade.view = v; }} style={[s, { overflow: 'hidden' }] as never}>{poster}<Playing src={src} node={node} p={p} facade={facade} /></View>;
}

function Playing({ src, node, p, facade }: { src: string; node: Node; p: Props; facade: Facade | null }) {
  const source = assetFor(src);
  const uri = typeof source === 'object' && source && 'uri' in source ? String(source.uri) : null;
  const player = video!.useVideoPlayer(uri, (v) => { v.loop = Boolean(p.loop); v.muted = Boolean(p.muted); if (p.autoPlay) v.play(); });
  useEffect(() => {
    if (!facade) return undefined;
    const own = facade as unknown as Record<string, unknown>;
    own.play = () => { player.play(); return Promise.resolve(); };
    own.pause = () => player.pause();
    const heard = [
      player.addListener('playToEnd', () => (p.onEnded as ((e: unknown) => void) | undefined)?.(makeEvent('ended', facade))),
      player.addListener('statusChange', ((e: { status: string }) => {
        if (e.status === 'readyToPlay') { (p.onLoadedData as ((e: unknown) => void) | undefined)?.(makeEvent('loadeddata', facade)); (p.onCanPlay as ((e: unknown) => void) | undefined)?.(makeEvent('canplay', facade)); }
        if (e.status === 'error') (p.onError as ((e: unknown) => void) | undefined)?.(makeEvent('error', facade));
      }) as never),
    ];
    return () => heard.forEach((h) => h.remove());
  });
  // Out of view it stands still: a playing film costs battery and makes scrolling slow.
  const wanted = Boolean(p.autoPlay);
  useEffect(() => {
    if (!facade || !wanted || p.controls || Platform.OS === 'web') return undefined;
    return watchView(facade, (seen) => { try { if (seen) player.play(); else player.pause(); } catch { /* already gone */ } });
  }, [facade, wanted, player, p.controls]);
  const { VideoView } = video!;
  return <VideoView player={player} nativeControls={Boolean(p.controls)} contentFit={node.css['object-fit'] === 'contain' ? 'contain' : node.css['object-fit'] === 'cover' ? 'cover' : p.controls ? 'contain' : 'cover'} surfaceType="textureView" style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }} />;
}
