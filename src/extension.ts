import * as vscode from 'vscode';
import { VideoPlayerProvider } from './videoPlayerProvider';

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(VideoPlayerProvider.register(context));
}

export function deactivate() {}
