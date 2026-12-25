import test from 'node:test';
import assert from 'node:assert/strict';

import * as React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { WorkspaceEditor } from '../plugin-src/client/workspace-editor.js';

function textOf(root) {
  return ['p', 'code', 'h3', 'button', 'span', 'strong']
    .map((type) => root.findAllByType(type).map((node) => node.children.join('')).join(' '))
    .join(' ');
}

function findButton(root, label) {
  return root.findAllByType('button').find((node) => node.children.join('') === label);
}

const picker = {
  listDirectory: async () => ({ path: '/tmp/new-ws', home: '/tmp', crumbs: [], entries: [], truncated: false }),
  pickDirectory: async () => null,
};

async function openPicker(renderer) {
  const root = renderer.root;
  await act(async () => {
    findButton(root, '选择目录').props.onClick();
  });
  return root;
}

test('点「选择此目录」直接保存并关闭，不再有二次确认', async () => {
  const saved = [];
  let renderer;
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(WorkspaceEditor, {
      workspace: '/tmp/old-ws',
      directoryPicker: picker,
      onSave: async (value) => { saved.push(value); },
    }));
  });
  const root = await openPicker(renderer);

  assert.equal(root.findAllByProps({ role: 'alertdialog' }).length, 0);
  await act(async () => {
    await root.findByProps({ className: 'dim-directoryPickerPrimary' }).props.onClick();
  });
  assert.deepEqual(saved, ['/tmp/new-ws']);
  assert.equal(root.findAllByProps({ role: 'dialog' }).length, 0);
});

test('保存失败时弹窗保持打开并显示错误', async () => {
  let renderer;
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(WorkspaceEditor, {
      workspace: '/tmp/old-ws',
      directoryPicker: picker,
      onSave: async () => { throw new Error('工作区不存在'); },
    }));
  });
  const root = await openPicker(renderer);

  await act(async () => {
    await root.findByProps({ className: 'dim-directoryPickerPrimary' }).props.onClick();
  });
  assert.equal(root.findAllByProps({ role: 'dialog' }).length, 1);
  assert.match(textOf(root.findByProps({ role: 'dialog' })), /工作区不存在/);
});

test('目录选择器底部使用可换行的行结构，不被第三方注入的快捷行挤坏', async () => {
  let renderer;
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(WorkspaceEditor, {
      workspace: '/tmp/old-ws',
      directoryPicker: picker,
      onSave: async () => {},
    }));
  });
  const root = await openPicker(renderer);
  const footer = root.findByProps({ className: 'dim-directoryPickerFooter' });
  const mainRow = footer.findByProps({ className: 'dim-directoryPickerFooterMain' });
  assert.ok(findButton(mainRow, '取消'));
  assert.ok(findButton(mainRow, '选择此目录'));
  assert.ok(mainRow.findByProps({ className: 'dim-directoryPickerNotice' }));
  assert.ok(mainRow.findByProps({ className: 'dim-directoryPickerActions' }));
});
