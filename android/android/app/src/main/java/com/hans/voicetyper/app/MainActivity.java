package com.hans.voicetyper.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(VoiceBridgePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
