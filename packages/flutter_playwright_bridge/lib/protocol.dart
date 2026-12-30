import 'dart:convert';

typedef Json = Map<String, dynamic>;

const methods = [
  'handshake',
  'findElements',
  'findMany',
  'setMode',
  'jumpUntilVisible',
  'frameTimings',
  'resumeEditor',
  'waitForIdle',
  'wheelStep',
  'scrollIntoView',
  'getSnapshot',
  'captureScreenshot',
];

bool _name(Object? value) => value is String && value.isNotEmpty;

bool _icon(Object? value) {
  if (value is! Json) return false;
  final codePoint = value['codePoint'];
  final hasPackage = value.containsKey('fontPackage');
  return value.length == (hasPackage ? 3 : 2) &&
      _name(value['fontFamily']) &&
      codePoint is num &&
      codePoint >= 0 &&
      codePoint <= 0x10ffff &&
      codePoint == codePoint.truncate() &&
      (!hasPackage || _name(value['fontPackage']));
}

bool _selector(Object? value) {
  if (value is! Json) return false;
  if (value.containsKey('role')) {
    return !(value.containsKey('containingText') &&
            value.containsKey('containingIcon')) &&
        value.entries.every(
          (entry) => switch (entry.key) {
            'role' || 'label' || 'containingText' => _name(entry.value),
            'containingIcon' => _icon(entry.value),
            _ => false,
          },
        );
  }
  if (value.length != 1) return false;
  final entry = value.entries.single;
  return switch (entry.key) {
    'key' || 'label' || 'text' || 'hint' || 'tooltip' => _name(entry.value),
    'icon' => _icon(entry.value),
    _ => false,
  };
}

bool _locator(Object? value) =>
    value is List && value.isNotEmpty && value.every(_selector);

bool _integer(Object? value, int max) =>
    value is num && value >= 1 && value <= max && value == value.truncate();

bool _validParams(String method, Json params) {
  final locator = params['locator'];
  final timeout = params['timeoutMs'];
  switch (method) {
    case 'handshake':
      return params.isEmpty ||
          params.length == 1 && params['diagnostics'] is bool;
    case 'findMany':
      final paths = params['locators'];
      return params.length == 1 &&
          paths is List &&
          paths.isNotEmpty &&
          paths.length <= 64 &&
          paths.every(_locator);
    case 'setMode':
      return params.length == 1 &&
          (params['mode'] == 'normal' || params['mode'] == 'fast');
    case 'frameTimings':
      return params.length == 1 && params['recording'] is bool;
    case 'jumpUntilVisible':
      return params.length == 5 &&
          _locator(params['anchor']) &&
          _locator(params['target']) &&
          (params['direction'] == -1 || params['direction'] == 1) &&
          _integer(params['maxSteps'], 1000) &&
          _integer(timeout, 2147483647);
  }
  final needsSession = method == 'resumeEditor';
  final needsLocator =
      method == 'findElements' ||
      method == 'wheelStep' ||
      method == 'scrollIntoView' ||
      needsSession;
  final needsTimeout = method == 'waitForIdle' || method == 'scrollIntoView';
  final hasEditor = params.containsKey('editor');
  if (hasEditor && (method != 'findElements' || params['editor'] != true)) {
    return false;
  }
  return params.length ==
          (needsLocator ? 1 : 0) +
              (needsTimeout ? 1 : 0) +
              (needsSession ? 1 : 0) +
              (hasEditor ? 1 : 0) &&
      (!needsLocator || _locator(locator)) &&
      (!needsSession || _name(params['session'])) &&
      (!needsTimeout || _integer(timeout, 2147483647));
}

Json event(String name, Json data) => {'v': 1, 'event': name, 'data': data};

class ProtocolError implements Exception {
  final String code;
  final String message;
  const ProtocolError(this.code, this.message);
}

Future<String> handleCommand(
  String wire,
  Future<Object> Function(String method, Json params) run,
) async {
  String? id;
  String fail(String code, String message) => jsonEncode({
    'v': 1,
    'id': id,
    'error': {'code': code, 'message': message},
  });
  final Object? request;
  try {
    request = jsonDecode(wire);
  } on FormatException {
    return fail('invalidRequest', 'Malformed JSON');
  }
  if (request is! Json || !_name(request['id'])) {
    return fail('invalidRequest', 'Expected a request with a nonempty id');
  }
  id = request['id'] as String;
  final method = request['method'];
  final params = request['params'];
  if (request.length != 4 ||
      request['v'] is! num ||
      method is! String ||
      params is! Json) {
    return fail('invalidRequest', 'Expected v, id, method and params');
  }
  if (request['v'] != 1) return fail('unsupportedVersion', 'Expected v1');
  if (!methods.contains(method))
    return fail('unknownMethod', 'Unknown command');
  if (!_validParams(method, params))
    return fail('invalidRequest', 'Invalid params for $method');
  if (params.containsKey('timeoutMs'))
    params['timeoutMs'] = (params['timeoutMs'] as num).toInt();
  try {
    final result = await run(method, params);
    return jsonEncode({'v': 1, 'id': id, 'method': method, 'result': result});
  } on ProtocolError catch (error) {
    return fail(error.code, error.message);
  } catch (_) {
    return fail('internal', 'Command failed');
  }
}
