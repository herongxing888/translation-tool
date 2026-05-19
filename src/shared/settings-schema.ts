export type TextProviderId = 'bing' | 'google-free' | 'deepseek' | 'kimi';
export type ImageProviderId = 'deepseek-vl' | 'kimi-vision';

export interface Settings {
  providers: {
    webpage: TextProviderId;
    subtitle: TextProviderId;
    image: ImageProviderId;
  };
  apiKeys: Partial<Record<TextProviderId | ImageProviderId, string>>;
  freeEngineFallback: {
    primary: 'bing' | 'google-free';
    secondary: 'bing' | 'google-free';
  };
  subtitleStyle: {
    fontSize: 'sm' | 'md' | 'lg';
    position: 'top' | 'bottom';
    showOriginal: boolean;
  };
  cache: {
    maxSizeMB: number;
  };
}

export const DEFAULT_SETTINGS: Settings = {
  providers: {
    webpage: 'bing',
    subtitle: 'bing',
    image: 'deepseek-vl',
  },
  apiKeys: {},
  freeEngineFallback: {
    primary: 'bing',
    secondary: 'google-free',
  },
  subtitleStyle: {
    fontSize: 'md',
    position: 'bottom',
    showOriginal: true,
  },
  cache: {
    maxSizeMB: 200,
  },
};
