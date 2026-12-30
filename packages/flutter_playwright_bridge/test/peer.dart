import 'dart:convert';
import 'dart:io';
import 'package:flutter_playwright_bridge/protocol.dart';

Future<void> main() async {
  await for (final line
      in stdin.transform(utf8.decoder).transform(const LineSplitter())) {
    print(
      await handleCommand(line, (method, params) async {
        switch (method) {
          case 'handshake':
            print(jsonEncode(event('appReady', {})));
            return {
              'sdkVersion': '0.1.0-alpha.6',
              'platform': 'web',
              'viewport': {'width': 800, 'height': 600},
              'devicePixelRatio': 2,
              'commands': methods,
              'ready': true,
              'idle': true,
              'mode': 'normal',
            };
          case 'setMode':
            return {'mode': params['mode']};
          case 'findMany':
            return [for (final _ in params['locators'] as List) <Json>[]];
          case 'jumpUntilVisible':
            return {'steps': 2};
          case 'frameTimings':
            return {
              'recording': params['recording'],
              'frames': 0,
              'maxTotalMs': 0,
            };
          case 'wheelStep':
            return {
              'point': {'x': 10, 'y': 20},
              'delta': {'x': 0, 'y': 120},
            };
          case 'findElements':
            return [
              if (params['editor'] == true)
                {
                  'handle': 'a',
                  'parent': null,
                  'bounds': {'x': 0, 'y': 0, 'width': 30, 'height': 20},
                  'visible': true,
                  'hitPoint': null,
                  'focused': true,
                  'editor': {
                    'handle': 'editor-a',
                    'selectedAll': true,
                    'matches': true,
                    'session': 'session-a',
                  },
                },
            ];
          case 'getSnapshot':
            return [];
          case 'waitForIdle':
          case 'resumeEditor':
            return <String, dynamic>{};
          case 'scrollIntoView':
            throw const ProtocolError('notFound', 'No match');
          default:
            throw const ProtocolError('unsupported', 'Screenshot unavailable');
        }
      }),
    );
  }
}
