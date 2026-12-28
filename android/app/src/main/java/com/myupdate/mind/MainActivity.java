package com.myupdate.mind;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MindSyncNativePlugin.class);
        super.onCreate(savedInstanceState);
        MindSyncNativePlugin.ensureChannels(this);
    }
}
